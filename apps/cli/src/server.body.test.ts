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

function setup(): { ctx: CliContext; handle: (req: Request) => Promise<Response> } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-body-'));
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
      failover: { enabled: true, max_retries: 3 },
    }),
    { mode: 0o600 },
  );
  const ctx: CliContext = {
    runtime,
    paths,
    configFile,
    flags: {},
    opts: { quiet: true },
  };
  return { ctx, handle: createUnifiedHandler(ctx) };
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
  expect(session.status).toBe(200);
  const { csrf } = (await session.json()) as { csrf: string };
  return { cookie, csrf };
}

function api(
  handle: (req: Request) => Promise<Response>,
  auth: { cookie: string; csrf: string },
  url: string,
  method: string,
  body?: unknown,
) {
  return handle(
    new Request(`http://127.0.0.1:7410${url}`, {
      method,
      headers: {
        cookie: auth.cookie,
        'content-type': 'application/json',
        'x-ocproxy-csrf': auth.csrf,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

describe('dashboard POST bodies through the unified handler', () => {
  test('POST /api/tokens keeps the request body', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/tokens', 'POST', { name: 'cursor' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { name: string; token: string | null };
    expect(body.name).toBe('cursor');
    expect(body.token).toBeTruthy();
  });

  test('POST /api/failover applies the request body', async () => {
    const { ctx, handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/failover', 'POST', { enabled: false, max_retries: 5 });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; failover: { enabled: boolean; max_retries: number } };
    expect(body.failover).toEqual({ enabled: false, max_retries: 5 });
    const stored = JSON.parse(fs.readFileSync(ctx.configFile, 'utf8')) as {
      failover: { enabled: boolean; max_retries: number };
    };
    expect(stored.failover).toEqual({ enabled: false, max_retries: 5 });
  });

  test('POST /api/tunnel sees the action field', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/tunnel', 'POST', { action: 'use' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('name is required');
  });

  test('POST /api/settings still applies its own body', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/settings', 'POST', { port: 7450 });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; settings: { port: number } };
    expect(body.settings.port).toBe(7450);
  });

  test('malformed JSON is rejected with 400', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await handle(
      new Request('http://127.0.0.1:7410/api/tokens', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'content-type': 'application/json',
          'x-ocproxy-csrf': auth.csrf,
        },
        body: '{not-json',
      }),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/json|body/i);
  });
});
