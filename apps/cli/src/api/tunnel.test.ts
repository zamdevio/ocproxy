import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import type { CliContext } from '../types';
import { handleTunnelApi } from './tunnel';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-tunnel-api-'));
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
  fs.writeFileSync(path.join(paths.config, 'config.json'), JSON.stringify({ port: 7410 }), { mode: 0o600 });
  const cert = path.join(home, '.cloudflared', 'cert.pem');
  fs.mkdirSync(path.dirname(cert), { recursive: true });
  fs.writeFileSync(cert, 'cert');
  const runs: string[][] = [];
  const rt = createBunRuntimeAdapters();
  const ctx: CliContext = {
    runtime: {
      ...rt,
      system: { ...rt.system, homedir: () => home },
      process: {
        ...rt.process,
        run: async (command: string, args: string[]) => {
          runs.push([command, ...args]);
          if (args[1] === 'list') {
            return { exitCode: 0, stdout: 'ID NAME CREATED\nid1 my-tunnel 2026-01-01', stderr: '' };
          }
          return { exitCode: 0, stdout: 'ok', stderr: '' };
        },
      },
    },
    paths,
    configFile: path.join(paths.config, 'config.json'),
    flags: {},
    opts: { quiet: true },
  };
  return { ctx, runs };
}

function req(url: string, method = 'GET', body?: unknown): Request {
  return new Request(`http://127.0.0.1${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('tunnel API', () => {
  test('GET /api/tunnel lists named tunnels and cert status', async () => {
    const { ctx } = setup();
    const res = await handleTunnelApi(ctx, req('/api/tunnel'), new URL('http://127.0.0.1/api/tunnel'), {});
    expect(res?.status).toBe(200);
    const body = (await res?.json()) as { tunnels: Array<{ id: string; name: string }>; logged_in: boolean };
    expect(body.tunnels).toEqual([{ id: 'id1', name: 'my-tunnel' }]);
    expect(body.logged_in).toBe(true);
  });

  test('POST /api/tunnel rejects unknown actions and missing names', async () => {
    const { ctx } = setup();
    const bad = await handleTunnelApi(
      ctx,
      req('/api/tunnel', 'POST', { action: 'nope' }),
      new URL('http://127.0.0.1/api/tunnel'),
      {},
    );
    expect(bad?.status).toBe(400);
    expect(((await bad?.json()) as { error: string }).error).toContain('action must be');
    const missing = await handleTunnelApi(
      ctx,
      req('/api/tunnel', 'POST', { action: 'use' }),
      new URL('http://127.0.0.1/api/tunnel'),
      {},
    );
    expect(missing?.status).toBe(400);
    expect(((await missing?.json()) as { error: string }).error).toBe('name is required');
  });

  test('create calls cloudflared and rejects non-zero exits', async () => {
    const { ctx, runs } = setup();
    const ok = await handleTunnelApi(
      ctx,
      req('/api/tunnel', 'POST', { action: 'create', name: 'demo' }),
      new URL('http://127.0.0.1/api/tunnel'),
      {},
    );
    expect(ok?.status).toBe(200);
    expect(runs).toContainEqual(['cloudflared', 'tunnel', 'create', 'demo']);

    ctx.runtime.process.run = async () => ({ exitCode: 1, stdout: '', stderr: 'boom' });
    const failed = await handleTunnelApi(
      ctx,
      req('/api/tunnel', 'POST', { action: 'create', name: 'demo' }),
      new URL('http://127.0.0.1/api/tunnel'),
      {},
    );
    expect(failed?.status).toBe(400);
    expect(((await failed?.json()) as { error: string }).error).toBe('boom');
  });

  test('unrelated paths return null', async () => {
    const { ctx } = setup();
    expect(await handleTunnelApi(ctx, req('/api/settings'), new URL('http://127.0.0.1/api/settings'), {})).toBeNull();
  });
});
