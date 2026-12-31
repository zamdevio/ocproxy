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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-service-api-'));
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
  const spawned: string[][] = [];
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      port: 7410,
      ui: { token_hash: runtime.crypto.sha256(ADMIN), token_prefix: ADMIN.slice(0, 12) },
    }),
    { mode: 0o600 },
  );
  const ctx: CliContext = {
    runtime: {
      ...runtime,
      process: {
        ...runtime.process,
        spawnDetached: (_cmd, args) => {
          spawned.push(args);
          return 1;
        },
      },
    },
    paths,
    configFile,
    flags: {},
    opts: { quiet: true },
  };
  return { handle: createUnifiedHandler(ctx), spawned };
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

function postService(
  handle: (req: Request) => Promise<Response>,
  auth: { cookie: string; csrf: string },
  action: string,
) {
  return handle(
    new Request('http://127.0.0.1:7410/api/service', {
      method: 'POST',
      headers: {
        cookie: auth.cookie,
        'content-type': 'application/json',
        'x-ocproxy-csrf': auth.csrf,
      },
      body: JSON.stringify({ name: 'proxy', action }),
    }),
  );
}

describe('dashboard service control', () => {
  test('POST start is rejected because the dashboard cannot start a stopped service', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await postService(handle, auth, 'start');
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('action must be stop, restart, or rebind');
  });

  test('POST stop replies with JSON before the process is asked to exit', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await postService(handle, auth, 'stop');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, action: 'stop' });
  });

  test('POST restart replies with JSON and schedules a detached restart', async () => {
    const { handle, spawned } = setup();
    const auth = await signedIn(handle);
    const res = await postService(handle, auth, 'restart');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, action: 'restart' });
    expect(spawned).toEqual([]);
    await Bun.sleep(600);
    expect(spawned.some((args) => args.includes('service') && args.includes('restart'))).toBe(true);
  });
});
