import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { handleEgressApi } from './commands/egress-api';
import { ControlError } from './control';
import { addEgress, listEgress, removeEgress, replaceEgress, resetEgress } from './egress-control';
import type { CliContext } from './types';

const dirs: string[] = [];
const runtime = createBunRuntimeAdapters();

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function home(): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-egress-'));
  dirs.push(root);
  const paths: PathSet = {
    config: root,
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'logs'),
    runtime: path.join(root, 'runtime'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(root, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify({ port: 7410, egress: 'direct' }), { mode: 0o600 });
  return { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
}

const request = (url: string, method: string, body?: unknown) =>
  new Request(`http://127.0.0.1${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  });

async function api(ctx: CliContext, method: string, url: string, body?: unknown) {
  const res = (await handleEgressApi(ctx, request(url, method, body), new URL(`http://127.0.0.1${url}`))) as Response;
  return { status: res.status, body: (await res.json()) as any };
}

describe('egress control', () => {
  test('empty allowlist is direct; add, replace, remove, reset stay in sync', () => {
    const ctx = home();
    expect(listEgress(ctx)).toEqual([]);
    expect(addEgress(ctx, 'socks5://127.0.0.1:1080', 'cli')).toEqual(['socks5://127.0.0.1:1080']);
    expect(addEgress(ctx, 'http://proxy:8080', 'cli')).toHaveLength(2);
    expect(() => addEgress(ctx, 'socks5://127.0.0.1:1080', 'cli')).toThrow('already present');
    expect(replaceEgress(ctx, 'http://proxy:8080', 'http://proxy2:8080', 'cli')).toEqual([
      'socks5://127.0.0.1:1080',
      'http://proxy2:8080',
    ]);
    expect(() => replaceEgress(ctx, 'missing', 'http://x', 'cli')).toThrow('not found');
    expect(() => replaceEgress(ctx, 'http://proxy2:8080', 'socks5://127.0.0.1:1080', 'cli')).toThrow('already present');
    expect(removeEgress(ctx, 'http://proxy2:8080', 'cli')).toEqual(['socks5://127.0.0.1:1080']);
    expect(resetEgress(ctx, 'cli')).toEqual([]);
    expect(JSON.parse(fs.readFileSync(ctx.configFile, 'utf8')).egress).toBe('direct');
    expect(() => addEgress(ctx, '  ', 'cli')).toThrow(ControlError);
  });

  test('API: add, replace, reset, remove, probe', async () => {
    const ctx = home();
    expect((await api(ctx, 'GET', '/api/egress')).body).toEqual({ egress: [], mode: 'direct' });
    expect((await api(ctx, 'POST', '/api/egress', { url: 'http://a:8080' })).body.mode).toBe('allowlist');
    expect((await api(ctx, 'POST', '/api/egress', { url: 'http://a:8080' })).status).toBe(400);
    expect(
      (await api(ctx, 'POST', '/api/egress', { replace: { from: 'http://a:8080', to: 'http://b:8080' } })).body.egress,
    ).toEqual(['http://b:8080']);
    const probed = await api(ctx, 'POST', '/api/egress/probe', {});
    expect(probed.body.probes[0].name).toBe('http://b:8080');
    expect(probed.body.probes[0].reachable).toBe(false);
    expect((await api(ctx, 'DELETE', '/api/egress?url=http%3A%2F%2Fb%3A8080')).body.mode).toBe('direct');
    expect((await api(ctx, 'POST', '/api/egress', { reset: true })).body.egress).toEqual([]);
    expect((await api(ctx, 'DELETE', '/api/egress')).status).toBe(400);
    expect(await handleEgressApi(ctx, request('/api/other', 'GET'), new URL('http://h/api/other'))).toBeNull();
  });
});
