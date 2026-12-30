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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-dash-'));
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
