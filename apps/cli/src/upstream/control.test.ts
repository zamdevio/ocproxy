import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { handleUpstreamsApi } from '../api/upstreams';
import { upstreamFlagsFrom } from '../commands/upstream';
import { ControlError } from '../control';
import type { CliContext } from '../types';
import {
  addUpstream,
  clearDefaultUpstream,
  getUpstream,
  listUpstreams,
  setDefaultUpstream,
  testUpstream,
  updateUpstream,
} from './control';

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

  test('provider test sends custom headers and walks configured egress', async () => {
    const seen: Array<{ header: string | null; via: string }> = [];
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        seen.push({ header: req.headers.get('x-org'), via: 'direct' });
        if (req.headers.get('x-org') !== 'acme') return new Response('missing header', { status: 401 });
        return Response.json({ data: [{ id: 'm1' }] });
      },
    });
    try {
      const ctx = home();
      const stored = JSON.parse(fs.readFileSync(ctx.configFile, 'utf8')) as {
        upstreams: { paid: { base_url?: string } };
        egress?: string;
      };
      stored.upstreams.paid.base_url = `http://127.0.0.1:${server.port}/v1`;
      stored.egress = 'http://127.0.0.1:9';
      fs.writeFileSync(ctx.configFile, JSON.stringify(stored), { mode: 0o600 });
      ctx.runtime.network.fetchViaProxy = async (input, init, proxyUrl) => {
        seen.push({ header: new Headers(init?.headers).get('x-org'), via: String(proxyUrl) });
        return fetch(input, init);
      };
      const health = await testUpstream(ctx, 'paid');
      expect(health.ok).toBe(true);
      expect(seen.some((row) => row.header === 'acme')).toBe(true);
      expect(seen.some((row) => row.via === 'http://127.0.0.1:9')).toBe(true);
    } finally {
      server.stop(true);
    }
  });

  test('CLI flags: none clears, bad numbers fail in the accessor', () => {
    const flags = upstreamFlagsFrom(home({ rpm: 'none', 'context-window': '64000', header: 'none', 'api-key': 'off' }));
    expect(flags).toEqual({ requestsPerMinute: null, contextWindow: 64_000, headers: null, apiKey: null });
    const ctx = home();
    expect(() => updateUpstream(ctx, 'paid', upstreamFlagsFrom(home({ rpm: 'lots' })), 'cli')).toThrow(/whole number/);
    expect(() => upstreamFlagsFrom(home({ type: 'unlisted' }))).toThrow(
      /type must be one of.*format 'gemini' maps to type 'google'/,
    );
  });

  test('catalog URL is stored per provider and rejected when it is not http(s)', () => {
    const ctx = home();
    updateUpstream(ctx, 'paid', { catalogUrl: 'https://paid.example/catalog' }, 'cli');
    expect(getUpstream(ctx, 'paid').catalog_url).toBe('https://paid.example/catalog');
    expect(() => updateUpstream(ctx, 'paid', { catalogUrl: 'ftp://paid.example/catalog' }, 'cli')).toThrow(
      /catalog URL must be http or https/,
    );
    updateUpstream(ctx, 'paid', { catalogUrl: null }, 'cli');
    expect(getUpstream(ctx, 'paid').catalog_url).toBeNull();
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
    expect(raw.headers).toEqual({ 'X-Org': 'acme2' });
    const secrets = JSON.parse(fs.readFileSync(path.join(path.dirname(ctx.configFile), 'secrets.json'), 'utf8'));
    expect(secrets.upstreams.paid.headers).toEqual({ Authorization: 'Bearer zzz' });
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
    expect(paid?.cfg.type).toBe('openai'); // schema 7 renamed openai-compatible
    expect(JSON.stringify(list)).not.toContain('sk-live');
    expect((await call(ctx, 'POST', '/api/upstreams', { name: 'x', type: 'unlisted' }))?.status).toBe(400);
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
    const providers = (await (await call(ctx, 'GET', '/api/providers'))?.json()) as {
      upstreams: Array<{ name: string }>;
    };
    expect(providers.upstreams.some((row) => row.name === 'paid')).toBe(true);
  });

  test('POST /api/upstreams requires a real name and type, and accepts declared formats', async () => {
    const ctx = home();
    expect((await call(ctx, 'POST', '/api/upstreams', {}))?.status).toBe(400);
    expect((await call(ctx, 'POST', '/api/upstreams', { name: 'broken' }))?.status).toBe(400);
    expect((await call(ctx, 'POST', '/api/upstreams', { type: 'openai' }))?.status).toBe(400);
    const res = await call(ctx, 'POST', '/api/upstreams', {
      name: 'Venice2',
      type: 'openai',
      base_url: 'https://api.venice.ai/api/v1',
      api_key: 'sk-venice',
      formats: [
        { type: 'openai', probe: 'passed' },
        { type: 'anthropic', probe: 'untested' },
      ],
    });
    expect(res?.status).toBe(200);
    // Declared formats start untested; a probe is required to earn `passed`.
    expect(getUpstream(ctx, 'Venice2').formats).toEqual([
      { type: 'openai', probe: 'untested' },
      { type: 'anthropic', probe: 'untested' },
    ]);
    const listed = (await (await call(ctx, 'GET', '/api/upstreams'))?.json()) as {
      upstreams: Array<{ name: string; cfg: { formats: Array<{ type: string; probe: string }> } }>;
    };
    expect(listed.upstreams.find((u) => u.name === 'Venice2')?.cfg.formats).toEqual([
      { type: 'openai', probe: 'untested' },
      { type: 'anthropic', probe: 'untested' },
    ]);
  });

  test('PATCH formats round-trip and POST probe persists a real verdict', async () => {
    const ctx = home();
    const patched = await call(ctx, 'PATCH', '/api/upstreams/paid', {
      formats: [{ type: 'openai', probe: 'untested' }],
    });
    expect(patched?.status).toBe(200);
    expect(getUpstream(ctx, 'paid').formats).toEqual([{ type: 'openai', probe: 'untested' }]);

    // No upstream server at localhost:1 — the probe must record a failed verdict.
    const probe = await call(ctx, 'POST', '/api/upstreams/paid/probe', { format: 'openai', model: 'm1' });
    expect(probe?.status).toBe(200);
    const outcome = (await probe?.json()) as { format: string; probe: string; model: string };
    expect(outcome.format).toBe('openai');
    expect(outcome.probe).toBe('failed');
    expect(outcome.model).toBe('m1');
    expect(getUpstream(ctx, 'paid').formats).toEqual([{ type: 'openai', probe: 'failed' }]);
  });

  test('adding a format keeps a passed verdict on formats that stay declared', async () => {
    const ctx = home();
    updateUpstream(ctx, 'paid', { formats: [{ type: 'openai', probe: 'untested' }] }, 'cli');
    const store = JSON.parse(fs.readFileSync(ctx.configFile, 'utf8'));
    store.upstreams.paid.formats = [{ type: 'openai', probe: 'passed' }];
    fs.writeFileSync(ctx.configFile, JSON.stringify(store), { mode: 0o600 });
    const patched = await call(ctx, 'PATCH', '/api/providers/paid', {
      formats: [
        { type: 'openai', probe: 'passed' },
        { type: 'anthropic', probe: 'untested' },
      ],
    });
    expect(patched?.status).toBe(200);
    expect(getUpstream(ctx, 'paid').formats).toEqual([
      { type: 'openai', probe: 'passed' },
      { type: 'anthropic', probe: 'untested' },
    ]);
    expect(
      (await call(ctx, 'PATCH', '/api/providers/paid', { formats: [{ type: 'anthropic', probe: 'passed' }] }))?.status,
    ).toBe(400);
  });
});

describe('Bug E/F — upstream type naming and formats pass-through', () => {
  test('--type gemini aliases to google and the error maps type vs format', () => {
    expect(upstreamFlagsFrom(home({ type: 'gemini' })).type).toBe('google');
    expect(upstreamFlagsFrom(home({ type: 'google' })).type).toBe('google');
    expect(() => upstreamFlagsFrom(home({ type: 'nope' }))).toThrow(/type must be one of/);
  });

  test('add --formats honors type:probe while set cannot invent passed', () => {
    const ctx = home({ formats: 'openai:passed,anthropic:untested', 'base-url': 'https://api.example.com/v1' });
    addUpstream(ctx, 'fresh', upstreamFlagsFrom(ctx), 'cli');
    expect(getUpstream(ctx, 'fresh').formats).toEqual([
      { type: 'openai', probe: 'passed' },
      { type: 'anthropic', probe: 'untested' },
    ]);
    expect(() => updateUpstream(ctx, 'fresh', upstreamFlagsFrom(home({ formats: 'gemini:passed' })), 'cli')).toThrow(
      /cannot be marked passed without a probe/,
    );
    updateUpstream(ctx, 'fresh', upstreamFlagsFrom(home({ formats: 'openai:passed,anthropic:untested' })), 'cli');
    expect(getUpstream(ctx, 'fresh').formats).toEqual([
      { type: 'openai', probe: 'passed' },
      { type: 'anthropic', probe: 'untested' },
    ]);
  });
});
