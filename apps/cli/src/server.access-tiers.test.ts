import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AccessCapability, PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createUnifiedHandler } from './server';
import type { CliContext } from './types';

const dirs: string[] = [];
const outerHome = process.env.OCPROXY_HOME;
const ADMIN = 'dashboard-admin-token';

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

function setup(extraUi: Record<string, unknown> = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-access-'));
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
      ui: { token_hash: runtime.crypto.sha256(ADMIN), token_prefix: ADMIN.slice(0, 12), ...extraUi },
    }),
    { mode: 0o600 },
  );
  const ctx: CliContext = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return { handle: createUnifiedHandler(ctx), configFile };
}

function cookieFrom(res: Response): string {
  const match = (res.headers.get('set-cookie') ?? '').match(/ocproxy_session=([^;]+)/);
  if (!match) throw new Error('no session cookie');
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

function remoteRequest(auth: { cookie: string; csrf: string }, url: string, method = 'GET', body?: unknown): Request {
  return new Request(url, {
    method,
    headers: {
      cookie: auth.cookie,
      'x-ocproxy-csrf': auth.csrf,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe('access-tiers-0 server boundary', () => {
  test('remote data writes are denied by default with capability_denied', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const cases: Array<[string, string, unknown]> = [
      ['https://demo.trycloudflare.com/api/storage/sweep', 'POST', {}],
      ['https://demo.trycloudflare.com/api/storage/clear', 'POST', { store: 'usage', older_than: '7d' }],
      ['https://demo.trycloudflare.com/api/inspector', 'DELETE', undefined],
      ['https://host.ts.net/api/config/key', 'POST', { key: 'storage.retention.usage', value: '7d' }],
    ];
    for (const [url, method, body] of cases) {
      const res = await handle(remoteRequest(auth, url, method, body));
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: 'capability_denied', capability: 'manage-data' });
    }
    // Other raw config keys stay local-only without a capability_denied code.
    const raw = await handle(
      remoteRequest(auth, 'https://demo.trycloudflare.com/api/config/key', 'POST', {
        key: 'tools_mode',
        value: 'client',
      }),
    );
    expect(raw.status).toBe(403);
    expect(((await raw.json()) as { code?: string }).code).toBeUndefined();
  });

  test('opt-in manage-data allows remote retention, clear, and sweep', async () => {
    const { handle, configFile } = setup();
    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    cfg.ui.access = { cloudflared: { 'manage-data': true } };
    fs.writeFileSync(configFile, JSON.stringify(cfg), { mode: 0o600 });
    const auth = await signedIn(handle);
    const retention = await handle(
      remoteRequest(auth, 'https://demo.trycloudflare.com/api/config/key', 'POST', {
        key: 'storage.retention.usage',
        value: '7d',
      }),
    );
    expect(retention.status).toBe(200);
    const sweep = await handle(remoteRequest(auth, 'https://demo.trycloudflare.com/api/storage/sweep', 'POST', {}));
    expect(sweep.status).toBe(200);
    const clear = await handle(
      remoteRequest(auth, 'https://demo.trycloudflare.com/api/storage/clear', 'POST', {
        store: 'usage',
        older_than: '7d',
      }),
    );
    expect(clear.status).toBe(200);
    const inspect = await handle(remoteRequest(auth, 'https://demo.trycloudflare.com/api/inspector', 'DELETE'));
    expect(inspect.status).toBe(200);
  });

  test('view can be denied on a public surface while local stays full power', async () => {
    const { handle, configFile } = setup();
    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    cfg.ui.access = { tailscale: { view: false } };
    fs.writeFileSync(configFile, JSON.stringify(cfg), { mode: 0o600 });
    const auth = await signedIn(handle);
    const denied = await handle(remoteRequest(auth, 'https://host.ts.net/api/storage'));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: 'capability_denied', capability: 'view' });
    const deniedInspector = await handle(remoteRequest(auth, 'https://host.ts.net/api/inspector'));
    expect(deniedInspector.status).toBe(403);
    const local = await handle(new Request('http://127.0.0.1:7410/api/storage', { headers: { cookie: auth.cookie } }));
    expect(local.status).toBe(200);
  });

  test('write capabilities gate tokens, providers, settings, tunnel, and pair/token', async () => {
    const { handle, configFile } = setup();
    const auth = await signedIn(handle);
    const cases: Array<[string, AccessCapability]> = [
      ['https://demo.trycloudflare.com/api/tokens', 'manage-tokens'],
      ['https://demo.trycloudflare.com/api/providers', 'manage-upstreams'],
      ['https://demo.trycloudflare.com/api/settings', 'manage-settings'],
      ['https://demo.trycloudflare.com/api/tunnel', 'manage-exposure'],
      ['https://demo.trycloudflare.com/api/pair/token', 'manage-tokens'],
    ];
    for (const [url, capability] of cases) {
      const res = await handle(remoteRequest(auth, url, 'POST', {}));
      expect(res.status, url).toBe(403);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.code, url).toBe('capability_denied');
      expect(body.capability, url).toBe(capability);
    }

    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    cfg.ui.access = {
      cloudflared: {
        'manage-tokens': true,
        'manage-upstreams': true,
        'manage-settings': true,
        'manage-exposure': true,
      },
    };
    fs.writeFileSync(configFile, JSON.stringify(cfg), { mode: 0o600 });
    for (const [url] of cases) {
      const res = await handle(remoteRequest(auth, url, 'POST', {}));
      expect(res.status, url).not.toBe(403);
    }
  });

  test('session reports surface and capability map for the client', async () => {
    const { handle, configFile } = setup();
    const auth = await signedIn(handle);
    const local = await handle(new Request('http://127.0.0.1:7410/api/session', { headers: { cookie: auth.cookie } }));
    const localBody = (await local.json()) as { surface: string; access: Record<string, boolean> };
    expect(localBody.surface).toBe('local');
    expect(localBody.access['manage-data']).toBe(true);

    const remote = await handle(
      new Request('https://demo.trycloudflare.com/api/session', { headers: { cookie: auth.cookie } }),
    );
    const remoteBody = (await remote.json()) as { surface: string; access: Record<string, boolean> };
    expect(remoteBody.surface).toBe('cloudflared');
    expect(remoteBody.access.view).toBe(true);
    expect(remoteBody.access['manage-data']).toBe(false);

    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    cfg.ui.access = { cloudflared: { 'manage-data': true } };
    fs.writeFileSync(configFile, JSON.stringify(cfg), { mode: 0o600 });
    const granted = await handle(
      new Request('https://demo.trycloudflare.com/api/session', { headers: { cookie: auth.cookie } }),
    );
    expect(((await granted.json()) as { access: Record<string, boolean> }).access['manage-data']).toBe(true);
  });

  test('tailnet surfaces honor the same capability matrix', async () => {
    const { handle, configFile } = setup();
    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    cfg.ui.access = { tailscale: { 'manage-data': true } };
    fs.writeFileSync(configFile, JSON.stringify(cfg), { mode: 0o600 });
    const auth = await signedIn(handle);
    const res = await handle(
      remoteRequest(auth, 'https://host.ts.net/api/storage/clear', 'POST', {
        store: 'usage',
        older_than: '7d',
      }),
    );
    expect(res.status).toBe(200);
  });

  test('mutating routes without earlier capability maps are denied remotely', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const cases: Array<[string, string, unknown, AccessCapability]> = [
      ['https://demo.trycloudflare.com/api/failover', 'POST', { enabled: false }, 'manage-settings'],
      ['https://demo.trycloudflare.com/api/logs?name=proxy', 'DELETE', undefined, 'manage-data'],
      ['https://demo.trycloudflare.com/api/sessions/limit', 'POST', { max: 3 }, 'manage-settings'],
      ['https://demo.trycloudflare.com/api/backup/import', 'POST', {}, 'manage-data'],
    ];
    for (const [url, method, body, capability] of cases) {
      const res = await handle(remoteRequest(auth, url, method, body));
      expect(res.status, url).toBe(403);
      expect(await res.json(), url).toMatchObject({ code: 'capability_denied', capability });
    }
  });

  test('view: false blocks all API reads and events, not only storage and inspector', async () => {
    const { handle, configFile } = setup();
    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    cfg.ui.access = { tailscale: { view: false } };
    fs.writeFileSync(configFile, JSON.stringify(cfg), { mode: 0o600 });
    const auth = await signedIn(handle);
    for (const pathName of ['/api/settings', '/api/usage', '/api/logs', '/api/events', '/api/config/validate']) {
      const res = await handle(remoteRequest(auth, `https://host.ts.net${pathName}`));
      expect(res.status, pathName).toBe(403);
      expect(await res.json(), pathName).toMatchObject({ code: 'capability_denied', capability: 'view' });
    }
  });

  test('first-run onboarding can save exposure remotely while onboarded is false', async () => {
    const { handle } = setup({ onboarded: false });
    const auth = await signedIn(handle);
    const allowed = await handle(
      remoteRequest(auth, 'https://demo.trycloudflare.com/api/settings', 'POST', {
        expose: true,
        expose_cloudflared: true,
        expose_tailscale: false,
        onboarded: true,
      }),
    );
    expect(allowed.status).toBe(200);
    const denied = await handle(
      remoteRequest(auth, 'https://demo.trycloudflare.com/api/settings', 'POST', { port: 7420 }),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: 'capability_denied', capability: 'manage-settings' });
  });

  test('onboarding cannot grant itself access capabilities remotely', async () => {
    const { handle } = setup({ onboarded: false });
    const auth = await signedIn(handle);
    const res = await handle(
      remoteRequest(auth, 'https://demo.trycloudflare.com/api/settings', 'POST', {
        access: { cloudflared: { 'manage-settings': true, 'manage-tokens': true } },
        onboarded: true,
      }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'capability_denied', capability: 'manage-settings' });
  });

  test('authenticated requests refresh the sliding session cookie', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await handle(new Request('http://127.0.0.1:7410/api/settings', { headers: { cookie: auth.cookie } }));
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('ocproxy_session=');
    expect(setCookie).toContain('Max-Age=');
  });

  test('onboarding may save usage retention remotely before setup finishes', async () => {
    const { handle } = setup({ onboarded: false });
    const auth = await signedIn(handle);
    const allowed = await handle(
      remoteRequest(auth, 'https://demo.trycloudflare.com/api/config/key', 'POST', {
        key: 'storage.retention.usage',
        value: '14d',
      }),
    );
    expect(allowed.status).toBe(200);
    const pool = await handle(
      remoteRequest(auth, 'https://demo.trycloudflare.com/api/config/key', 'POST', {
        key: 'storage.retention.logs',
        value: '14d',
      }),
    );
    expect(pool.status).toBe(200);
  });

  test('malformed cookie values do not crash the dashboard handler', async () => {
    const { handle } = setup();
    const res = await handle(new Request('http://127.0.0.1:7410/login', { headers: { cookie: 'theme=%' } }));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('ocproxy');
  });
});
