import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createUnifiedHandler } from './server';
import { LOCAL_CONTROL_HEADER, localControlFile } from './service/local-control';
import type { CliContext } from './types';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const ADMIN = 'dashboard-admin-token';

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-local-'));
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
      clients: { local: { token_hash: runtime.crypto.sha256('ocp_local_token'), token_prefix: 'ocp_local_to' } },
    }),
    { mode: 0o600 },
  );
  const ctx: CliContext = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return { handle: createUnifiedHandler(ctx), ctx, paths };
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

describe('local control secret and dashboard CORS', () => {
  test('loopback mint and session list refuse callers without the local control secret', async () => {
    const { handle, ctx } = setup();
    const mint = await handle(new Request('http://127.0.0.1:7410/api/pair/mint', { method: 'POST' }));
    expect(mint.status).toBe(401);
    const sessions = await handle(new Request('http://127.0.0.1:7410/api/sessions'));
    expect(sessions.status).toBe(401);
    const revoke = await handle(new Request('http://127.0.0.1:7410/api/sessions/revoke-all', { method: 'POST' }));
    expect(revoke.status).toBe(401);

    const secret = fs.readFileSync(localControlFile(ctx), 'utf8').trim();
    expect(secret.length).toBeGreaterThan(16);
    if (process.platform !== 'win32') expect(fs.statSync(localControlFile(ctx)).mode & 0o777).toBe(0o600);

    const headers = { [LOCAL_CONTROL_HEADER]: secret };
    const minted = await handle(new Request('http://127.0.0.1:7410/api/pair/mint', { method: 'POST', headers }));
    expect(minted.status).toBe(200);
    expect(((await minted.json()) as { nonce: string }).nonce.length).toBeGreaterThan(8);
    const listed = await handle(new Request('http://127.0.0.1:7410/api/sessions', { headers }));
    expect(listed.status).toBe(200);
  });

  test('a signed-in local dashboard session can still mint and list sessions', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const minted = await handle(
      new Request('http://127.0.0.1:7410/api/pair/mint', {
        method: 'POST',
        headers: { cookie: auth.cookie, 'x-ocproxy-csrf': auth.csrf },
      }),
    );
    expect(minted.status).toBe(200);
    const listed = await handle(
      new Request('http://127.0.0.1:7410/api/sessions', { headers: { cookie: auth.cookie } }),
    );
    expect(listed.status).toBe(200);
  });

  test('dashboard routes do not reflect Origin; health and the data plane still do', async () => {
    const { handle } = setup();
    const origin = { origin: 'https://evil.example' };
    const dash = await handle(new Request('http://127.0.0.1:7410/api/pair/status', { headers: origin }));
    expect(dash.headers.get('access-control-allow-origin')).toBeNull();

    const health = await handle(new Request('http://127.0.0.1:7410/health', { headers: origin }));
    expect(health.headers.get('access-control-allow-origin')).toBe('https://evil.example');
    expect(await health.json()).toEqual({ ok: true });

    const info = await handle(new Request('http://127.0.0.1:7410/api/node-info', { headers: origin }));
    expect(info.headers.get('access-control-allow-origin')).toBe('https://evil.example');

    const preflight = await handle(
      new Request('http://127.0.0.1:7410/v1/chat/completions', { method: 'OPTIONS', headers: origin }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://evil.example');

    const dashPreflight = await handle(
      new Request('http://127.0.0.1:7410/api/sessions', { method: 'OPTIONS', headers: origin }),
    );
    expect(dashPreflight.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('data-plane preflight allows Anthropic and Gemini SDK headers and exposes the reason header', async () => {
    const { handle } = setup();
    const origin = 'https://app.example';
    const preflight = await handle(
      new Request('http://127.0.0.1:7410/anthropic/v1/messages', {
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers':
            'authorization,content-type,x-goog-api-key,anthropic-version,anthropic-beta',
        },
      }),
    );
    expect(preflight.status).toBe(204);
    const allow = (preflight.headers.get('access-control-allow-headers') ?? '').toLowerCase();
    expect(allow).toContain('x-goog-api-key');
    expect(allow).toContain('anthropic-version');
    expect(allow).toContain('anthropic-beta');

    const health = await handle(new Request('http://127.0.0.1:7410/health', { headers: { origin } }));
    const expose = (health.headers.get('access-control-expose-headers') ?? '').toLowerCase();
    expect(expose).toContain('x-ocproxy-reason');
  });
});
