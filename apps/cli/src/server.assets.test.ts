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
  fs.writeFileSync(path.join(web, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  fs.writeFileSync(path.join(web, 'apple-touch-icon.png'), Uint8Array.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(web, 'inter.woff2'), FONT_BYTES);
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

  test('login page uses console tokens, Inter, favicon, and apple-touch-icon', async () => {
    const { handle } = setup();
    const res = await handle(new Request('http://127.0.0.1:7410/login'));
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('/favicon.svg');
    expect(body).toContain('/apple-touch-icon.png');
    expect(body).toContain('/inter.woff2');
    expect(body).toContain('#f8f8f8');
    expect(body).toContain('#101010');
    expect(body).toContain('Inter Variable');
    expect(body).not.toContain('#0b0b0c');
    expect(body).not.toContain('#FAF9F5');
  });

  test('login assets are served without a session', async () => {
    const { handle } = setup();
    const favicon = await handle(new Request('http://127.0.0.1:7410/favicon.svg'));
    expect(favicon.status).toBe(200);
    expect(favicon.headers.get('content-type')).toBe('image/svg+xml');
    const icon = await handle(new Request('http://127.0.0.1:7410/apple-touch-icon.png'));
    expect(icon.status).toBe(200);
    expect(icon.headers.get('content-type')).toBe('image/png');
    const font = await handle(new Request('http://127.0.0.1:7410/inter.woff2'));
    expect(font.status).toBe(200);
    expect(font.headers.get('content-type')).toBe('font/woff2');
    expect(new Uint8Array(await font.arrayBuffer())).toEqual(FONT_BYTES);
  });

  test('hashed dashboard fonts still require a session', async () => {
    const { handle } = setup();
    const res = await handle(new Request('http://127.0.0.1:7410/assets/inter.woff2'));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
  });

  test('/health body stays {ok:true} and names the side in headers', async () => {
    const { handle } = setup();
    const res = await handle(new Request('http://127.0.0.1:7410/health'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('x-ocproxy')).toBe('1');
    expect(res.headers.get('x-ocproxy-side')).toMatch(/^(win32|wsl1|wsl2|linux|darwin)$/);
  });

  test('anti-flash stamp uses the console backgrounds', async () => {
    const { handle } = setup();
    const cookie = await cookieFor(handle);
    const res = await handle(
      new Request('http://127.0.0.1:7410/', { headers: { cookie: `${cookie}; theme=dark; theme_resolved=dark` } }),
    );
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('#101010');
    expect(body).not.toContain('#0E0F12');
  });
});
