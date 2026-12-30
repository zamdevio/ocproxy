import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createUnifiedHandler } from './server';
import type { CliContext } from './types';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const ADMIN = 'dashboard-admin-token';
const SECRET = 'sk-live-import-secret';

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-import-'));
  dirs.push(home);
  const paths: PathSet = {
    config: path.join(home, 'config'),
    data: path.join(home, 'data'),
    state: path.join(home, 'state'),
    cache: path.join(home, 'cache'),
    logs: path.join(home, 'logs'),
    runtime: path.join(home, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const runtime = createBunRuntimeAdapters();
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      port: 7410,
      ui: { token_hash: runtime.crypto.sha256(ADMIN), token_prefix: ADMIN.slice(0, 12) },
      upstreams: {
        go: {
          type: 'openai-compatible',
          base_url: 'https://go.example/v1',
          api_key: SECRET,
        },
      },
    }),
    { mode: 0o600 },
  );
  const ctx: CliContext = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return { handle: createUnifiedHandler(ctx), configFile };
}

function cookieFrom(res: Response): string {
  const header = res.headers.get('set-cookie') ?? '';
  const match = header.match(/ocproxy_session=([^;]+)/);
  if (!match) throw new Error('no session cookie');
  return `ocproxy_session=${match[1]}`;
}

async function signedIn(handle: (req: Request) => Promise<Response>) {
  const login = await handle(new Request(`http://127.0.0.1:7410/?token=${encodeURIComponent(ADMIN)}`));
  expect(login.status).toBe(302);
  const cookie = cookieFrom(login);
  const session = await handle(new Request('http://127.0.0.1:7410/api/session', { headers: { cookie } }));
  const { csrf } = (await session.json()) as { csrf: string };
  return { cookie, csrf };
}

describe('config import API', () => {
  test('dry-run import returns only the plan, not restored secrets', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await handle(
      new Request('http://127.0.0.1:7410/api/import', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'x-ocproxy-csrf': auth.csrf,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          dry_run: true,
          config: { port: 7420, upstreams: { go: { type: 'openai-compatible', api_key: '***' } } },
        }),
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(body).not.toHaveProperty('config');
    expect(body.ok).toBe(true);
    expect(body.dry_run).toBe(true);
    expect(body.merged).toBe(true);
    expect(Array.isArray(body.changed)).toBe(true);
    expect(Array.isArray(body.kept)).toBe(true);
    expect(Object.keys(body).sort()).toEqual(['changed', 'dry_run', 'kept', 'merged', 'ok', 'unknown']);
  });
});
