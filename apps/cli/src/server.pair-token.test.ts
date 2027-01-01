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

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-pair-token-'));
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

describe('dashboard token prefix and session revoke', () => {
  test('custom token status does not echo a prefix', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const headers = {
      cookie: auth.cookie,
      'x-ocproxy-csrf': auth.csrf,
      'content-type': 'application/json',
    };
    const set = await handle(
      new Request('http://127.0.0.1:7410/api/pair/token', {
        method: 'POST',
        headers,
        body: JSON.stringify({ token: 'custom-dashboard-token' }),
      }),
    );
    expect(set.status).toBe(200);
    expect(((await set.json()) as { prefix: string | null }).prefix).toBeNull();
    const status = await handle(
      new Request('http://127.0.0.1:7410/api/pair/status', { headers: { cookie: auth.cookie } }),
    );
    expect(((await status.json()) as { prefix: string | null }).prefix).toBeNull();
  });

  test('pair status reports dashboard exposure flags for the surface chooser', async () => {
    const { handle, configFile } = setup();
    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8')) as Record<string, any>;
    cfg.ui = { ...cfg.ui, expose: false, expose_tailscale: true, expose_cloudflared: false };
    fs.writeFileSync(configFile, JSON.stringify(cfg), { mode: 0o600 });
    const auth = await signedIn(handle);
    const status = await handle(
      new Request('http://127.0.0.1:7410/api/pair/status', { headers: { cookie: auth.cookie } }),
    );
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({
      expose: false,
      expose_tailscale: true,
      expose_cloudflared: false,
    });
  });

  test('replacing the token can end existing sessions', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const before = await handle(new Request('http://127.0.0.1:7410/api/session', { headers: { cookie: auth.cookie } }));
    expect(before.status).toBe(200);
    const replaced = await handle(
      new Request('http://127.0.0.1:7410/api/pair/token', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'x-ocproxy-csrf': auth.csrf,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ token: 'replacement-token-16', revoke_sessions: true }),
      }),
    );
    expect(replaced.status).toBe(200);
    expect(((await replaced.json()) as { sessions_revoked?: number }).sessions_revoked).toBeGreaterThan(0);
    const after = await handle(new Request('http://127.0.0.1:7410/api/session', { headers: { cookie: auth.cookie } }));
    expect(after.status).toBe(401);
  });
});
