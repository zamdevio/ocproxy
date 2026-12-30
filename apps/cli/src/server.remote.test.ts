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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-remote-'));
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
      clients: {
        alice: { token_hash: runtime.crypto.sha256('alice-secret'), token_prefix: 'alice-secret' },
        playground: { token_hash: runtime.crypto.sha256('playground-secret'), token_prefix: 'playground' },
      },
    }),
    { mode: 0o600 },
  );
  const ctx: CliContext = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return { handle: createUnifiedHandler(ctx) };
}

function cookieFrom(res: Response): string {
  const header = res.headers.get('set-cookie') ?? '';
  const match = header.match(/ocproxy_session=([^;]+)/);
  if (!match) throw new Error(`no session cookie in ${header}`);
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

function get(
  handle: (req: Request) => Promise<Response>,
  auth: { cookie: string; csrf: string },
  url: string,
  extra: Record<string, string> = {},
) {
  return handle(
    new Request(`http://127.0.0.1:7410${url}`, {
      headers: { cookie: auth.cookie, ...extra },
    }),
  );
}

describe('remote dashboard config access', () => {
  test('remote GET /api/config is refused, while tokens and status still load', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const remote = { 'x-forwarded-for': '203.0.113.10' };

    const localConfig = await get(handle, auth, '/api/config');
    expect(localConfig.status).toBe(200);

    const remoteConfig = await get(handle, auth, '/api/config', remote);
    expect(remoteConfig.status).toBe(403);
    expect(((await remoteConfig.json()) as { error: string }).error).toBe('raw config is local-only');

    const remoteKey = await get(handle, auth, '/api/config/key?key=upstreams', remote);
    expect(remoteKey.status).toBe(403);

    const tokens = await get(handle, auth, '/api/tokens', remote);
    expect(tokens.status).toBe(200);
    const listed = (await tokens.json()) as { tokens: Array<{ name: string }> };
    expect(listed.tokens.some((token) => token.name === 'alice')).toBe(true);
    expect(listed.tokens.some((token) => token.name === 'playground')).toBe(false);

    const status = await get(handle, auth, '/api/status', remote);
    expect(status.status).toBe(200);
    const body = (await status.json()) as { port: number; reload_error: string | null };
    expect(body.port).toBe(7410);
    expect(body.reload_error).toBeNull();

    const missing = await get(handle, auth, '/api/nope');
    expect(missing.status).toBe(404);

    const expose = await get(handle, auth, '/api/expose');
    expect(expose.status).toBe(404);

    const session = await get(handle, auth, '/api/session', remote);
    expect(session.status).toBe(200);
    expect(((await session.json()) as { local: boolean }).local).toBe(false);

    const foreignHost = await handle(
      new Request('http://evil.example:7410/api/config', {
        headers: { cookie: auth.cookie },
      }),
    );
    expect(foreignHost.status).toBe(403);
    const foreignSession = await handle(
      new Request('http://evil.example:7410/api/session', {
        headers: { cookie: auth.cookie },
      }),
    );
    expect(((await foreignSession.json()) as { local: boolean }).local).toBe(false);
  });

  test('POST /api/config does not fall through to a second handler', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await handle(
      new Request('http://127.0.0.1:7410/api/config', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'content-type': 'application/json',
          'x-ocproxy-csrf': auth.csrf,
        },
        body: JSON.stringify({ port: 1 }),
      }),
    );
    expect(res.status).toBe(405);
  });
});
