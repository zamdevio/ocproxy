import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import type { CliContext } from '../types';
import { handleTailscaleApi } from './tailscale';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-ts-api-'));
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
  const runs: string[][] = [];
  const rt = createBunRuntimeAdapters();
  const ctx: CliContext = {
    runtime: {
      ...rt,
      process: {
        ...rt.process,
        run: async (command: string, args: string[]) => {
          runs.push([command, ...args]);
          if (args[0] === 'status' && args[1] === '--json') {
            return { exitCode: 0, stdout: JSON.stringify({ BackendState: 'Running' }), stderr: '' };
          }
          if (args[0] === 'ip' && args[1] === '-4') {
            return { exitCode: 0, stdout: '100.64.0.1\n', stderr: '' };
          }
          return { exitCode: 0, stdout: '{}', stderr: '' };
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

describe('tailscale API', () => {
  test('GET /api/tailscale returns state aliases', async () => {
    const { ctx } = setup();
    const res = await handleTailscaleApi(ctx, req('/api/tailscale'), new URL('http://127.0.0.1/api/tailscale'), {});
    expect(res?.status).toBe(200);
    const body = (await res?.json()) as { state: string; host?: string; serve?: unknown };
    expect(body.state).toBe('Running');
    expect('host' in body).toBe(true);
    expect('serve' in body).toBe(true);
  });

  test('POST /api/tailscale rejects unknown actions', async () => {
    const { ctx } = setup();
    const res = await handleTailscaleApi(
      ctx,
      req('/api/tailscale', 'POST', { action: 'nope' }),
      new URL('http://127.0.0.1/api/tailscale'),
      {},
    );
    expect(res?.status).toBe(400);
    expect(((await res?.json()) as { error: string }).error).toContain('action must be');
  });

  test('reset runs tailscale serve reset and surfaces failures', async () => {
    const { ctx, runs } = setup();
    const ok = await handleTailscaleApi(
      ctx,
      req('/api/tailscale', 'POST', { action: 'reset' }),
      new URL('http://127.0.0.1/api/tailscale'),
      {},
    );
    expect(ok?.status).toBe(200);
    expect(runs).toContainEqual(['tailscale', 'serve', 'reset']);

    ctx.runtime.process.run = async () => ({ exitCode: 1, stdout: '', stderr: 'tailnet down' });
    const failed = await handleTailscaleApi(
      ctx,
      req('/api/tailscale', 'POST', { action: 'reset' }),
      new URL('http://127.0.0.1/api/tailscale'),
      {},
    );
    expect(failed?.status).toBe(400);
    expect(((await failed?.json()) as { error: string }).error).toBe('tailnet down');
  });

  test('widen binds the current tailnet IP, not 0.0.0.0', async () => {
    const { ctx } = setup();
    const res = await handleTailscaleApi(
      ctx,
      req('/api/tailscale', 'POST', { action: 'widen' }),
      new URL('http://127.0.0.1/api/tailscale'),
      {},
    );
    expect(res?.status).toBe(200);
    expect(await res?.json()).toMatchObject({ ok: true, action: 'widen', host: '100.64.0.1' });
    const cfg = JSON.parse(fs.readFileSync(ctx.configFile, 'utf8')) as { host?: string };
    expect(cfg.host).toBe('100.64.0.1');
  });

  test('widen refuses when Tailscale has no IPv4 address', async () => {
    const { ctx } = setup();
    ctx.runtime.process.run = async () => ({ exitCode: 1, stdout: '', stderr: 'tailscale is stopped' });
    const res = await handleTailscaleApi(
      ctx,
      req('/api/tailscale', 'POST', { action: 'widen' }),
      new URL('http://127.0.0.1/api/tailscale'),
      {},
    );
    expect(res?.status).toBe(400);
    expect(((await res?.json()) as { error: string }).error).toContain('no IPv4 address');
  });

  test('unrelated paths return null', async () => {
    const { ctx } = setup();
    expect(
      await handleTailscaleApi(ctx, req('/api/settings'), new URL('http://127.0.0.1/api/settings'), {}),
    ).toBeNull();
  });
});
