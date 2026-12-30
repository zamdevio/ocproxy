import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createUnifiedHandler } from './server';
import type { CliContext } from './types';

const dirs: string[] = [];
const previousWebDir = process.env.OCPROXY_WEB_DIR;

afterEach(() => {
  if (previousWebDir === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_WEB_DIR');
  else process.env.OCPROXY_WEB_DIR = previousWebDir;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const ADMIN = 'dashboard-admin-token';
const FONT_BYTES = Uint8Array.from([0x77, 0x4f, 0x46, 0x32, 0x00, 0xff, 0x80, 0x01]);

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-assets-'));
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
  const web = path.join(paths.data, 'web');
  fs.mkdirSync(path.join(web, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(web, 'index.html'), '<html lang="en"><body>ok</body></html>');
  fs.writeFileSync(path.join(web, 'theme.js'), 'window.__theme = true;');
  fs.writeFileSync(path.join(web, 'robots.txt'), 'User-agent: *\n');
  fs.writeFileSync(path.join(web, 'assets', 'inter.woff2'), FONT_BYTES);
  process.env.OCPROXY_WEB_DIR = web;
  const runtime = createBunRuntimeAdapters();
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      port: 7410,
      ui: { token_hash: runtime.crypto.sha256(ADMIN), token_prefix: ADMIN.slice(0, 12) },
    }),
    { mode: 0o600 },
  );
  const ctx: CliContext = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return { handle: createUnifiedHandler(ctx) };
}

async function cookieFor(handle: (req: Request) => Promise<Response>) {
  const login = await handle(new Request(`http://127.0.0.1:7410/?token=${encodeURIComponent(ADMIN)}`));
  const header = login.headers.get('set-cookie') ?? '';
  const match = header.match(/ocproxy_session=([^;]+)/);
  if (!match) throw new Error('no session cookie');
  return `ocproxy_session=${match[1]}`;
}

describe('dashboard static assets', () => {
  test('woff2 fonts are served as the original bytes', async () => {
    const { handle } = setup();
    const cookie = await cookieFor(handle);
    const res = await handle(new Request('http://127.0.0.1:7410/assets/inter.woff2', { headers: { cookie } }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('font/woff2');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(FONT_BYTES);
  });

  test('robots.txt is served as text', async () => {
    const { handle } = setup();
    const cookie = await cookieFor(handle);
    const res = await handle(new Request('http://127.0.0.1:7410/robots.txt', { headers: { cookie } }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await res.text()).toContain('User-agent');
  });
});
