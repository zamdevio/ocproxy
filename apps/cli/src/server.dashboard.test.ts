import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { recordTrace } from '@ocproxy/proxy';
import { createUnifiedHandler } from './server';
import type { CliContext } from './types';

const dirs: string[] = [];
const outerHome = process.env.OCPROXY_HOME;

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

const ADMIN = 'dashboard-admin-token';

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-dash-'));
  dirs.push(home);
  process.env.OCPROXY_HOME = home;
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
      upstreams: {
        go: {
          type: 'openai-compatible',
          base_url: 'https://go.example/v1',
          api_key: 'secret-key',
          headers: { Authorization: 'Bearer secret' },
        },
      },
    }),
    { mode: 0o600 },
  );
  const models = path.join(paths.cache, 'models');
  fs.mkdirSync(models, { recursive: true });
  fs.writeFileSync(path.join(models, 'go.json'), JSON.stringify(['kept-model']));
  fs.writeFileSync(path.join(models, 'info-go.json'), JSON.stringify({ ids: ['phantom'] }));
  fs.writeFileSync(path.join(models, 'removed.json'), JSON.stringify(['stale']));
  const media = path.join(paths.data, 'inspector-media', 'trace-1');
  fs.mkdirSync(media, { recursive: true });
  fs.writeFileSync(path.join(media, 'shot.png'), 'png');
  fs.writeFileSync(
    path.join(paths.data, 'inspector.jsonl'),
    `${JSON.stringify({ id: 'trace-1', timestamp: '2026-12-30T00:00:00.000Z', client: 'playground', model: 'm', upstream: 'go', method: 'POST', path: '/v1/chat/completions', status: 200 })}\n`,
  );
  const ctx: CliContext = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return { handle: createUnifiedHandler(ctx), paths };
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

function api(
  handle: (req: Request) => Promise<Response>,
  auth: { cookie: string; csrf: string },
  url: string,
  method = 'GET',
  extra: Record<string, string> = {},
) {
  return handle(
    new Request(`http://127.0.0.1:7410${url}`, {
      method,
      headers: {
        cookie: auth.cookie,
        'x-ocproxy-csrf': auth.csrf,
        ...extra,
      },
    }),
  );
}

describe('dashboard bug regressions', () => {
  test('GET /api/config/key redacts secrets unless reveal=1', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const hidden = await api(handle, auth, '/api/config/key?key=upstreams.go.api_key');
    expect(hidden.status).toBe(200);
    expect(((await hidden.json()) as { value: string }).value).toBe('***');

    const parent = await api(handle, auth, '/api/config/key?key=upstreams');
    expect(parent.status).toBe(200);
    expect(((await parent.json()) as { value: { go: { api_key: string } } }).value.go.api_key).toBe('***');

    const revealed = await api(handle, auth, '/api/config/key?key=upstreams.go.api_key&reveal=1');
    expect(revealed.status).toBe(200);
    expect(((await revealed.json()) as { value: string }).value).toBe('secret-key');
  });

  test('inspector clear is local-only and removes media', async () => {
    const { handle, paths } = setup();
    const auth = await signedIn(handle);
    const remote = await api(handle, auth, '/api/inspector', 'DELETE', { 'x-forwarded-for': '203.0.113.10' });
    expect(remote.status).toBe(403);
    expect(fs.existsSync(path.join(paths.data, 'inspector-media', 'trace-1', 'shot.png'))).toBe(true);

    const cleared = await api(handle, auth, '/api/inspector', 'DELETE');
    expect(cleared.status).toBe(200);
    expect(fs.existsSync(path.join(paths.data, 'inspector-media'))).toBe(false);
    expect(fs.readFileSync(path.join(paths.data, 'inspector.jsonl'), 'utf8').trim()).toBe('');
  });

  test('inspector media outside the raster/audio/video allowlist is an attachment', async () => {
    const { handle, paths } = setup();
    const auth = await signedIn(handle);
    const dataDir = paths.data;
    const mediaDir = path.join(dataDir, 'inspector-media', 'trace-html');
    fs.mkdirSync(mediaDir, { recursive: true });
    fs.writeFileSync(path.join(mediaDir, 'page.html'), '<script>alert(1)</script>');
    recordTrace(createBunRuntimeAdapters(), {
      id: 'trace-html',
      timestamp: '2026-12-30T00:00:00.000Z',
      client: 'playground',
      model: 'm',
      upstream: 'go',
      method: 'POST',
      path: '/v1/chat/completions',
      status: 200,
      latency_ms: 1,
      media: [{ kind: 'file', direction: 'response', name: 'page.html', mime: 'text/html', bytes: 25 }],
    });
    const html = await api(handle, auth, '/api/inspector/media/trace-html/page.html');
    expect(html.status).toBe(200);
    expect(html.headers.get('content-disposition')).toContain('attachment');
    expect(html.headers.get('x-content-type-options')).toBe('nosniff');
    expect(html.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");

    const pngDir = path.join(dataDir, 'inspector-media', 'trace-png');
    fs.mkdirSync(pngDir, { recursive: true });
    fs.writeFileSync(path.join(pngDir, 'shot.png'), 'png');
    recordTrace(createBunRuntimeAdapters(), {
      id: 'trace-png',
      timestamp: '2026-12-30T00:00:00.000Z',
      client: 'playground',
      model: 'm',
      upstream: 'go',
      method: 'POST',
      path: '/v1/chat/completions',
      status: 200,
      latency_ms: 1,
      media: [{ kind: 'image', direction: 'response', name: 'shot.png', mime: 'image/png', bytes: 3 }],
    });
    const png = await api(handle, auth, '/api/inspector/media/trace-png/shot.png');
    expect(png.status).toBe(200);
    expect(png.headers.get('content-disposition')).toBeNull();
    expect(png.headers.get('content-type')).toBe('image/png');
  });

  test('catalog URL is stored on the provider; settings refuse a new global catalog URL', async () => {
    const { handle, paths } = setup();
    const auth = await signedIn(handle);
    const json = { 'content-type': 'application/json' };
    const globalSet = await handle(
      new Request('http://127.0.0.1:7410/api/settings', {
        method: 'POST',
        headers: { cookie: auth.cookie, 'x-ocproxy-csrf': auth.csrf, ...json },
        body: JSON.stringify({ catalog_url: 'https://global.example/models' }),
      }),
    );
    expect(globalSet.status).toBe(400);
    expect(((await globalSet.json()) as { error: string }).error).toMatch(/catalog_url is per provider/);

    const patched = await handle(
      new Request('http://127.0.0.1:7410/api/providers/go', {
        method: 'PATCH',
        headers: { cookie: auth.cookie, 'x-ocproxy-csrf': auth.csrf, ...json },
        body: JSON.stringify({ catalog_url: 'https://go.example/catalog' }),
      }),
    );
    expect(patched.status).toBe(200);
    const view = (await patched.json()) as { upstream: { catalog_url: string | null } };
    expect(view.upstream.catalog_url).toBe('https://go.example/catalog');
    const stored = JSON.parse(fs.readFileSync(path.join(paths.config, 'config.json'), 'utf8')) as {
      catalog_url?: string;
      upstreams: { go: { catalog_url?: string } };
    };
    expect(stored.catalog_url).toBeUndefined();
    expect(stored.upstreams.go.catalog_url).toBe('https://go.example/catalog');
  });

  test('PATCH formats keeps a passed probe when another format is added', async () => {
    const { handle, paths } = setup();
    const configFile = path.join(paths.config, 'config.json');
    const stored = JSON.parse(fs.readFileSync(configFile, 'utf8')) as {
      upstreams: { go: { formats?: Array<{ type: string; probe: string }> } };
    };
    stored.upstreams.go.formats = [{ type: 'openai', probe: 'passed' }];
    fs.writeFileSync(configFile, JSON.stringify(stored), { mode: 0o600 });
    const auth = await signedIn(handle);
    const patched = await handle(
      new Request('http://127.0.0.1:7410/api/providers/go', {
        method: 'PATCH',
        headers: {
          cookie: auth.cookie,
          'x-ocproxy-csrf': auth.csrf,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          formats: [
            { type: 'openai', probe: 'passed' },
            { type: 'gemini', probe: 'untested' },
          ],
        }),
      }),
    );
    expect(patched.status).toBe(200);
    const body = (await patched.json()) as { upstream: { formats: Array<{ type: string; probe: string }> } };
    expect(body.upstream.formats).toEqual([
      { type: 'openai', probe: 'passed' },
      { type: 'gemini', probe: 'untested' },
    ]);
  });

  test('GET /api/tokens reports inherited formats from the token providers', async () => {
    const { handle, paths } = setup();
    const cfg = JSON.parse(fs.readFileSync(path.join(paths.config, 'config.json'), 'utf8')) as {
      clients?: Record<string, unknown>;
      upstreams: { go: { formats?: unknown } };
    };
    cfg.clients = {
      alice: {
        token_hash: createBunRuntimeAdapters().crypto.sha256('ocp_alice_token'),
        token_prefix: 'ocp_alice_t',
        upstreams: ['go'],
      },
    };
    cfg.upstreams.go.formats = [{ type: 'openai', probe: 'passed' }];
    fs.writeFileSync(path.join(paths.config, 'config.json'), `${JSON.stringify(cfg)}\n`, { mode: 0o600 });
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/tokens');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tokens: Array<{ name: string; formats: string[] }> };
    expect(body.tokens.find((row) => row.name === 'alice')?.formats).toEqual(['openai']);
  });

  test('GET /api/inspector reports capture off until the local config switch is set', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const before = await api(handle, auth, '/api/inspector');
    expect(before.status).toBe(200);
    expect(((await before.json()) as { enabled?: boolean }).enabled).toBe(false);
    const remote = await handle(
      new Request('http://127.0.0.1:7410/api/config/key', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'x-ocproxy-csrf': auth.csrf,
          'content-type': 'application/json',
          'x-ocproxy-peer': '203.0.113.9',
        },
        body: JSON.stringify({ key: 'storage.inspector.enabled', value: true }),
      }),
    );
    expect(remote.status).toBe(403);
    const saved = await handle(
      new Request('http://127.0.0.1:7410/api/config/key', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'x-ocproxy-csrf': auth.csrf,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ key: 'storage.inspector.enabled', value: true }),
      }),
    );
    expect(saved.status).toBe(200);
    const after = await api(handle, auth, '/api/inspector');
    expect(((await after.json()) as { enabled?: boolean }).enabled).toBe(true);
  });

  test('POST /api/config/key refuses a schema_version change', async () => {
    const { handle, paths } = setup();
    const auth = await signedIn(handle);
    const refused = await handle(
      new Request('http://127.0.0.1:7410/api/config/key', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'x-ocproxy-csrf': auth.csrf,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ key: 'schema_version', value: 8 }),
      }),
    );
    expect(refused.status).toBe(400);
    const stored = JSON.parse(fs.readFileSync(path.join(paths.config, 'config.json'), 'utf8')) as {
      schema_version?: number;
    };
    expect(stored.schema_version ?? 6).toBe(6);
  });

  test('GET /api/storage reports byte counts and sweep is local-only', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/storage');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { total: number; media: number; inspector_trace_cap?: number | null };
    expect(body.total).toBeGreaterThanOrEqual(0);
    expect(body.media).toBeGreaterThanOrEqual(0);
    expect(body.inspector_trace_cap).toBe(200);
    const sweep = await api(handle, auth, '/api/storage/sweep', 'POST');
    expect(sweep.status).toBe(200);
    const remote = await handle(
      new Request('http://127.0.0.1:7410/api/storage/sweep', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'x-ocproxy-csrf': auth.csrf,
          'x-ocproxy-peer': '203.0.113.9',
        },
      }),
    );
    expect(remote.status).toBe(403);
    const cleared = await handle(
      new Request('http://127.0.0.1:7410/api/storage/clear', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'x-ocproxy-csrf': auth.csrf,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ store: 'usage', older_than: '7d' }),
      }),
    );
    expect(cleared.status).toBe(200);
    const remoteClear = await handle(
      new Request('http://127.0.0.1:7410/api/storage/clear', {
        method: 'POST',
        headers: {
          cookie: auth.cookie,
          'x-ocproxy-csrf': auth.csrf,
          'content-type': 'application/json',
          'x-ocproxy-peer': '203.0.113.9',
        },
        body: JSON.stringify({ store: 'usage', older_than: '7d' }),
      }),
    );
    expect(remoteClear.status).toBe(403);
  });

  test('GET /api/usage and /metrics read imported usage rows', async () => {
    const { handle, paths } = setup();
    const configFile = path.join(paths.config, 'config.json');
    const config = JSON.parse(fs.readFileSync(configFile, 'utf8')) as Record<string, unknown>;
    config.ui = { ...(config.ui as Record<string, unknown>), metrics: true };
    fs.writeFileSync(configFile, JSON.stringify(config), { mode: 0o600 });
    const ts = Date.now();
    const dir = path.join(paths.state, 'usage');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `${new Date(ts).toISOString().slice(0, 10)}.jsonl`),
      `${JSON.stringify({ ts, client: 'local', upstream: 'go', status: 200, ms: 8, bytesIn: 4, bytesOut: 6 })}\n${JSON.stringify({ ts: ts + 1, client: 'local', upstream: 'go', status: 500, ms: 9, bytesIn: 1, bytesOut: 1 })}\n`,
    );
    const auth = await signedIn(handle);
    const usage = await api(handle, auth, '/api/usage');
    expect(usage.status).toBe(200);
    const body = (await usage.json()) as { totals: { requests: number; errors: number; bytesIn: number } };
    expect(body.totals).toMatchObject({ requests: 2, errors: 1, bytesIn: 5 });
    const metrics = await api(handle, auth, '/metrics');
    expect(metrics.status).toBe(200);
    const text = await metrics.text();
    expect(text).toContain('ocproxy_requests_total 2');
    expect(text).toContain('ocproxy_errors_total 1');
    expect(text).toContain('ocproxy_upstream_requests_total{upstream="go"} 2');
  });

  test('/api/status reports the host os for the profile icon', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/status');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { os?: { family: string | null; distro: string | null; label: string } };
    expect(body.os).toBeTruthy();
    expect(body.os?.label).toBeTruthy();
    expect(['windows', 'macos', 'linux', 'android', 'ios', null]).toContain(body.os?.family ?? null);
  });

  test('/api/status reports the serving proxy as running', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/status');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      services: Array<{ name: string; running: boolean; pid: number | null; port: number | null }>;
    };
    const proxy = body.services.find((row) => row.name === 'proxy');
    expect(proxy?.running).toBe(true);
    expect(proxy?.pid).toBeGreaterThan(0);
    expect(proxy?.port).toBe(7410);
  });

  test('/api/models lists only configured providers from their cache files', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/models');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { models: Record<string, string[]> };
    expect(body.models.go).toEqual(['kept-model']);
    expect(body.models['info-go']).toBeUndefined();
    expect(body.models.removed).toBeUndefined();
  });
});
