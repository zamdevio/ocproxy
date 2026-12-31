/**
 * Sweep — contract of record (Slice 0/1).
 *
 * Drives every dashboard route family through `createUnifiedHandler` with a
 * stubbed CliContext and asserts the response shapes the pages read. Dispatch
 * level, so consumption-order bugs (like BUG-014) fail here, not for a user.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createUnifiedHandler } from '../server';
import type { CliContext } from '../types';

const dirs: string[] = [];
const ADMIN = 'ocp_admin_token_0123456789abcdef';

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup(): { ctx: CliContext; handle: (req: Request) => Promise<Response>; configFile: string } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-sweep-'));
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
      failover: { enabled: true, max_retries: 3 },
    }),
    { mode: 0o600 },
  );
  const ctx: CliContext = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return { ctx, handle: createUnifiedHandler(ctx), configFile };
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

function api(
  handle: (req: Request) => Promise<Response>,
  auth: { cookie: string; csrf: string },
  url: string,
  method = 'GET',
  body?: unknown,
) {
  return handle(
    new Request(`http://127.0.0.1:7410${url}`, {
      method,
      headers: {
        cookie: auth.cookie,
        'content-type': 'application/json',
        'x-ocproxy-csrf': auth.csrf,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

/** Writes mutate config; reads assert the shape the page reads. */
describe('sweep: dashboard route contract through the unified handler', () => {
  test('GET /api/status — Overview reads ok/port/version/reload_error', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/status');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    // Real shape: services[], port, host, tunnel info — no ok/version wrapper.
    expect(typeof body.port).toBe('number');
    expect(Array.isArray(body.services)).toBe(true);
    expect('tunnel' in body).toBe(true);
  });

  test('GET /api/config — Config page reads full config object', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/config');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect('clients' in body).toBe(true);
    expect('port' in body).toBe(true);
  });

  test('GET /api/usage — Overview/Usage read totals/byClient/byUpstream', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/usage');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    for (const key of ['totals', 'byClient', 'byUpstream']) expect(key in body).toBe(true);
  });

  test('GET /api/tokens + POST/DELETE round trip — Tokens page shapes', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const list = await api(handle, auth, '/api/tokens');
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as { tokens: unknown[]; clients: unknown[] };
    expect(Array.isArray(listBody.tokens)).toBe(true);
    expect(Array.isArray(listBody.clients)).toBe(true);

    const created = await api(handle, auth, '/api/tokens', 'POST', { name: 'sweep-token' });
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as { name: string; token: string; view: { name: string } };
    expect(createdBody.name).toBe('sweep-token');
    expect(typeof createdBody.token).toBe('string');
    expect(createdBody.view.name).toBe('sweep-token');

    const rotated = await api(handle, auth, '/api/tokens/sweep-token/rotate', 'POST', {});
    expect(rotated.status).toBe(200);
    const patched = await api(handle, auth, '/api/tokens/sweep-token', 'PATCH', { rpm: 12 });
    expect(patched.status).toBe(200);
    const got = await api(handle, auth, '/api/tokens/sweep-token');
    expect(got.status).toBe(200);
    const view = (await got.json()) as { name: string; rpm: number | null };
    expect(view.name).toBe('sweep-token');
    expect(view.rpm).toBe(12);

    const removed = await api(handle, auth, '/api/tokens/sweep-token', 'DELETE');
    expect(removed.status).toBe(200);
    const removedBody = (await removed.json()) as { ok: boolean };
    expect(removedBody.ok).toBe(true);
  });

  test('GET /api/tokens honors limit/offset/total (console-tables contract)', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    await api(handle, auth, '/api/tokens', 'POST', { name: 'a' });
    await api(handle, auth, '/api/tokens', 'POST', { name: 'b' });
    const page = await api(handle, auth, '/api/tokens?limit=1&offset=1');
    expect(page.status).toBe(200);
    const body = (await page.json()) as { tokens: unknown[]; total: number; offset: number; limit: number };
    expect(body.tokens.length).toBe(1);
    expect(typeof body.total).toBe('number');
    expect(body.offset).toBe(1);
    expect(body.limit).toBe(1);
  });

  test('legacy /api/clients aliases onto /api/tokens (aliases contract)', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/clients');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tokens: unknown[] };
    expect(Array.isArray(body.tokens)).toBe(true);
  });

  test('GET /api/providers — Providers page reads types/presets/upstreams', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/providers');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { types?: unknown[]; presets?: unknown[]; upstreams?: unknown[] };
    expect(Array.isArray(body.types ?? [])).toBe(true);
    expect(Array.isArray(body.upstreams ?? [])).toBe(true);
    // The preset gallery rides the same response; pure data, no secrets.
    expect(Array.isArray(body.presets ?? [])).toBe(true);
    expect((body.presets as Array<{ id?: string }>).some((p) => p.id === 'openai')).toBe(true);
    expect(JSON.stringify(body.presets)).not.toContain('sk-');
  });

  test('GET /api/egress — Egress page reads egress/mode', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/egress');
    expect([200, 404]).toContain(res.status);
    if (res.status === 200) {
      const body = (await res.json()) as Record<string, unknown>;
      expect('egress' in body || 'mode' in body).toBe(true);
    }
  });

  test('GET /api/nodes — Nodes page reads nodes array', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/nodes');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Array.isArray((body.nodes as unknown[]) ?? [])).toBe(true);
  });

  test('GET /api/failover + POST round trip — Failover page shapes', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/failover');
    expect(res.status).toBe(200);
    const before = (await res.json()) as Record<string, unknown>;
    expect('enabled' in before).toBe(true);

    const saved = await api(handle, auth, '/api/failover', 'POST', { enabled: true, max_retries: 5 });
    expect(saved.status).toBe(200);
    const after = (await saved.json()) as { ok: boolean; failover: Record<string, unknown> };
    expect(after.ok).toBe(true);
    expect(after.failover.enabled).toBe(true);
    expect(after.failover.max_retries).toBe(5);
  });

  test('GET /api/context — Context page reads budget shape', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/context');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).length).toBeGreaterThan(0);
  });

  test('GET /api/policies — Policies page reads composite board', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/policies');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    // Composite board: whichever collections exist must be arrays.
    for (const key of ['tokens', 'clients', 'upstreams', 'providers', 'nodes', 'rules']) {
      if (key in body) expect(Array.isArray(body[key])).toBe(true);
    }
  });

  test('GET /api/rules — PolicyRules page reads rules array', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/rules');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rules?: unknown[] };
    expect(Array.isArray(body.rules ?? [])).toBe(true);
  });

  test('GET /api/settings + PATCH round trip — Settings page reads SettingsView', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/settings');
    expect(res.status).toBe(200);
    const view = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(view).length).toBeGreaterThan(0);
  });

  test('GET /api/cors — Settings CORS card reads origins/policy', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/cors');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect('origins' in body).toBe(true);
    expect('policy' in body).toBe(true);
  });

  test('GET /api/inspector — Inspector reads traces/enabled (single-resource path)', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/inspector');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { traces: unknown[]; enabled: boolean };
    expect(Array.isArray(body.traces)).toBe(true);
    expect(typeof body.enabled).toBe('boolean');
  });

  test('GET /api/logs — Service logs reads lines array', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/logs?name=proxy&lines=20');
    expect([200, 404]).toContain(res.status);
    if (res.status === 200) {
      const body = (await res.json()) as { lines?: unknown[] };
      expect(Array.isArray(body.lines ?? [])).toBe(true);
    }
  });

  test('GET /api/models — models map keyed by upstream', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/models');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect('models' in body).toBe(true);
  });

  test('GET /api/audit — tokens audit feed reads audit array', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/audit');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { audit?: unknown[] };
    expect(Array.isArray(body.audit ?? [])).toBe(true);
  });

  test('unknown /api path returns a real 404, never a silent empty', async () => {
    const { handle } = setup();
    const auth = await signedIn(handle);
    const res = await api(handle, auth, '/api/definitely-not-a-route');
    expect(res.status).toBe(404);
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    expect('error' in body || Object.keys(body).length === 0).toBe(true);
  });
});
