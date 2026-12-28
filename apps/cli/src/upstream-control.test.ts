import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { upstreamFlagsFrom } from './commands/upstream';
import { handleUpstreamsApi } from './commands/upstreams-api';
import { ControlError } from './control';
import type { CliContext } from './types';
import {
  clearDefaultUpstream,
  getUpstream,
  listUpstreams,
  setDefaultUpstream,
  updateUpstream,
} from './upstream-control';

const dirs: string[] = [];
const runtime = createBunRuntimeAdapters();
const outerHome = process.env.OCPROXY_HOME;

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

function home(flags: Record<string, string | boolean> = {}): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-upstream-'));
  dirs.push(root);
  // appendAudit resolves paths from OCPROXY_HOME; give each test its own log.
  process.env.OCPROXY_HOME = root;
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
  const upstreams = {
    paid: {
      type: 'openai-compatible',
      base_url: 'https://api.example.com/v1',
      api_key: 'sk-live-123',
      headers: { 'X-Org': 'acme', Authorization: 'Bearer zzz' },
    },
  };
  fs.writeFileSync(configFile, JSON.stringify({ upstreams, defaults: { upstream: 'paid' } }), { mode: 0o600 });
  return { runtime, paths, configFile, flags, opts: { quiet: true } };
}

const call = (ctx: CliContext, method: string, url: string, body?: unknown) =>
  handleUpstreamsApi(
    ctx,
    new Request(`http://127.0.0.1${url}`, {
      method,
      ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    new URL(`http://127.0.0.1${url}`),
  );

describe('upstream control', () => {
  test('views mask credentials and mark the default', () => {
    const ctx = home();
    const paid = getUpstream(ctx, 'paid');
    expect(paid.default).toBe(true);
    expect(paid.has_api_key).toBe(true);
    expect(paid.headers).toEqual({ 'X-Org': 'acme', Authorization: '***' });
    expect(JSON.stringify(listUpstreams(ctx))).not.toContain('sk-live');
    expect(() => getUpstream(ctx, 'ghost')).toThrow(ControlError);
  });

  test('CLI flags: none clears, bad numbers fail in the accessor', () => {
    const flags = upstreamFlagsFrom(home({ rpm: 'none', 'context-window': '64000', header: 'none', 'api-key': 'off' }));
    expect(flags).toEqual({ requestsPerMinute: null, contextWindow: 64_000, headers: null, apiKey: null });
    const ctx = home();
    expect(() => updateUpstream(ctx, 'paid', upstreamFlagsFrom(home({ rpm: 'lots' })), 'cli')).toThrow(/whole number/);
    expect(() => upstreamFlagsFrom(home({ type: 'gemini' }))).toThrow(/type must be one of/);
  });

  test('clear default round-trips', () => {
    const ctx = home();
    expect(clearDefaultUpstream(ctx, 'cli')).toBe('paid');
    expect(getUpstream(ctx, 'paid').default).toBe(false);
    expect(setDefaultUpstream(ctx, 'paid', 'cli')).toBeNull();
  });
});

describe('upstreams API', () => {
  test('edit keeps masked secrets, replaces write-only keys, and clears limits', async () => {
    const ctx = home();
    const res = await call(ctx, 'PATCH', '/api/upstreams/paid', {
      headers: { 'X-Org': 'acme2', Authorization: '***' },
      api_key: '',
      rpm: 40,
      context_window: 128000,
      enabled: false,
    });
    expect(res?.status).toBe(200);
    const raw = JSON.parse(fs.readFileSync(ctx.configFile, 'utf8')).upstreams.paid;
    expect(raw.headers).toEqual({ 'X-Org': 'acme2', Authorization: 'Bearer zzz' });
    const after = getUpstream(ctx, 'paid');
    expect(after.has_api_key).toBe(true);
    expect(after.rpm).toBe(40);
    expect(after.enabled).toBe(false);
    await call(ctx, 'PATCH', '/api/upstreams/paid', { api_key: null, rpm: '' });
    expect(getUpstream(ctx, 'paid').has_api_key).toBe(false);
    expect(getUpstream(ctx, 'paid').rpm).toBeNull();
    expect((await call(ctx, 'PATCH', '/api/upstreams/paid', { rpm: 0 }))?.status).toBe(400);
    expect((await call(ctx, 'PATCH', '/api/upstreams/paid', {}))?.status).toBe(400);
    expect((await call(ctx, 'PATCH', '/api/upstreams/ghost', { rpm: 5 }))?.status).toBe(404);
  });

  test('list, create, default clear, and the legacy policy route', async () => {
    const ctx = home();
    const list = (await (await call(ctx, 'GET', '/api/upstreams'))?.json()) as {
      upstreams: Array<{ name: string; default: boolean; cfg: { type: string } }>;
    };
    const paid = list.upstreams.find((u) => u.name === 'paid');
    expect(paid?.default).toBe(true);
    expect(paid?.cfg.type).toBe('openai-compatible');
    expect(JSON.stringify(list)).not.toContain('sk-live');
    expect((await call(ctx, 'POST', '/api/upstreams', { name: 'x', type: 'gemini' }))?.status).toBe(400);
    const created = await call(ctx, 'POST', '/api/upstreams', {
      name: 'local',
      type: 'openai-compatible',
      base_url: 'http://127.0.0.1:11434/v1',
      context_window: 32768,
    });
    expect(created?.status).toBe(200);
    expect(getUpstream(ctx, 'local').context_window).toBe(32768);
    expect((await call(ctx, 'DELETE', '/api/upstreams/local/default'))?.status).toBe(400);
    expect((await call(ctx, 'DELETE', '/api/upstreams/paid/default'))?.status).toBe(200);
    expect(getUpstream(ctx, 'paid').default).toBe(false);
    const policy = await call(ctx, 'PATCH', '/api/policies/upstreams/paid', { rpm: 12, concurrency: '' });
    expect(((await policy?.json()) as { upstream: { rpm: number } }).upstream.rpm).toBe(12);
    expect((await call(ctx, 'DELETE', '/api/upstreams/opencode-free'))?.status).toBe(400);
    expect((await call(ctx, 'DELETE', '/api/upstreams/local'))?.status).toBe(200);
    expect(await call(ctx, 'GET', '/api/upstreamsx')).toBeNull();
  });
});
