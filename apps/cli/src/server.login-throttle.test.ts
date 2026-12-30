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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-login-'));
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
  return { handle: createUnifiedHandler(ctx) };
}

function tokenGet(handle: (req: Request) => Promise<Response>, token: string, headers: Record<string, string> = {}) {
  return handle(new Request(`http://127.0.0.1:7410/?token=${encodeURIComponent(token)}`, { headers }));
}

function loginPost(handle: (req: Request) => Promise<Response>, token: string, headers: Record<string, string> = {}) {
  return handle(
    new Request('http://127.0.0.1:7410/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: `token=${encodeURIComponent(token)}`,
    }),
  );
}

describe('dashboard login throttle', () => {
  test('repeated wrong ?token= values trip the same lock as POST /login', async () => {
    const { handle } = setup();
    for (let i = 0; i < 5; i++) {
      const failed = await tokenGet(handle, `wrong-${i}`);
      expect(failed.headers.get('set-cookie') ?? '').not.toContain('ocproxy_session=');
    }
    const blockedToken = await tokenGet(handle, 'wrong-again');
    expect(blockedToken.status).toBe(429);
    const blockedForm = await loginPost(handle, 'wrong-form');
    expect(blockedForm.status).toBe(429);
    const blockedGood = await tokenGet(handle, ADMIN);
    expect(blockedGood.status).toBe(429);
  });

  test('POST /login failures also block ?token= sign-in', async () => {
    const { handle } = setup();
    for (let i = 0; i < 5; i++) {
      const failed = await loginPost(handle, `wrong-${i}`);
      expect(failed.status).toBe(401);
    }
    const blocked = await tokenGet(handle, ADMIN);
    expect(blocked.status).toBe(429);
  });

  test('tunnel callers are throttled per forwarded client, not as one loopback bucket', async () => {
    const { handle } = setup();
    const hop = {
      'x-ocproxy-peer': '127.0.0.1',
      host: 'dash.trycloudflare.com',
    };
    for (let i = 0; i < 5; i++) {
      const failed = await handle(
        new Request(`https://dash.trycloudflare.com/?token=wrong-${i}`, {
          headers: { ...hop, 'cf-connecting-ip': '203.0.113.10' },
        }),
      );
      expect(failed.headers.get('set-cookie') ?? '').not.toContain('ocproxy_session=');
    }
    const blocked = await handle(
      new Request('https://dash.trycloudflare.com/?token=wrong-again', {
        headers: { ...hop, 'cf-connecting-ip': '203.0.113.10' },
      }),
    );
    expect(blocked.status).toBe(429);
    const other = await handle(
      new Request(`https://dash.trycloudflare.com/?token=${encodeURIComponent(ADMIN)}`, {
        headers: { ...hop, 'cf-connecting-ip': '203.0.113.11' },
      }),
    );
    expect(other.status).toBe(302);
  });
});
