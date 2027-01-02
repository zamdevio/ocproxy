import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createUnifiedHandler } from './server';
import type { CliContext } from './types';

const dirs: string[] = [];
const outerHome = process.env.OCPROXY_HOME;

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

function setup(ui: Record<string, unknown>) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-expose-'));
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
    JSON.stringify({ port: 7410, ui: { token_hash: runtime.crypto.sha256('t'.repeat(32)), ...ui } }),
    { mode: 0o600 },
  );
  const ctx: CliContext = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return { handle: createUnifiedHandler(ctx), configFile, runtime, paths };
}

describe('dashboard exposure gating', () => {
  test('blocked surface browser navigation gets a styled HTML recovery page', async () => {
    const { handle } = setup({ expose_cloudflared: false });
    const res = await handle(
      new Request('https://tunnel.example.com/?pair=ocpair_test', {
        headers: {
          host: 'tunnel.example.com',
          'x-forwarded-for': '203.0.113.9',
          accept: 'text/html,application/xhtml+xml',
        },
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get('content-type') ?? '').toContain('text/html');
    const body = await res.text();
    expect(body).toContain('The dashboard is not exposed on this tunnel');
    expect(body).toContain('ocproxy config set ui.expose_cloudflared true');
    expect(body).toContain('tunnel.example.com');
    expect(body).not.toContain('dashboard_not_exposed');
  });

  test('blocked surface 403 carries the dashboard_not_exposed code marker', async () => {
    const { handle } = setup({ expose_cloudflared: false });
    // Remote (tunnel) host requests the dashboard; loopback peer via remote Host
    // simulates a browser on the tunnel.
    const res = await handle(
      new Request('https://tunnel.example.com/api/status', {
        headers: { host: 'tunnel.example.com', 'x-forwarded-for': '203.0.113.9' },
      }),
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string; code?: string };
    expect(body.error).toBe('dashboard is not exposed on this surface');
    expect(body.code).toBe('dashboard_not_exposed');
  });

  test('master gate off with surface flag on still blocks and names the master gate', async () => {
    const { handle } = setup({ expose: false, expose_tailscale: true });
    const res = await handle(
      new Request('https://host.ts.net/?pair=ocpair_test', {
        headers: { host: 'host.ts.net', 'x-forwarded-for': '203.0.113.9', accept: 'text/html' },
      }),
    );
    expect(res.status).toBe(403);
    const body = await res.text();
    expect(body).toContain('The dashboard is not exposed on the tailnet');
    expect(body).toContain('Allow dashboard on remote surfaces');
    expect(body).toContain('ocproxy config set ui.expose true');
    expect(body).not.toContain('Two switches are off');
  });

  test('surface+master blocked page reports both gates and the JSON 403 carries them', async () => {
    const { handle } = setup({ expose: false, expose_cloudflared: false });
    const json = await handle(
      new Request('https://tunnel.example.com/api/status', {
        headers: { host: 'tunnel.example.com', 'x-forwarded-for': '203.0.113.9' },
      }),
    );
    expect(json.status).toBe(403);
    expect(await json.json()).toMatchObject({
      code: 'dashboard_not_exposed',
      gates: ['master', 'cloudflared'],
    });
    const page = await handle(
      new Request('https://tunnel.example.com/', {
        headers: { host: 'tunnel.example.com', 'x-forwarded-for': '203.0.113.9', accept: 'text/html' },
      }),
    );
    const body = await page.text();
    expect(body).toContain('Allow dashboard on remote surfaces');
    expect(body).toContain('Dashboard on cloudflared');
    expect(body).toContain('ocproxy config set ui.expose true');
    expect(body).toContain('ocproxy config set ui.expose_cloudflared true');
  });

  test('blocked surface still serves the data plane', async () => {
    const { handle } = setup({ expose_cloudflared: false });
    const res = await handle(
      new Request('https://tunnel.example.com/openai/v1/models', {
        headers: { host: 'tunnel.example.com', authorization: `Bearer ${'k'.repeat(32)}` },
      }),
    );
    expect(res.status).not.toBe(403);
  });

  test('local surface is never blocked', async () => {
    const { handle } = setup({ expose: false, expose_tailscale: false, expose_cloudflared: false });
    const res = await handle(new Request('http://127.0.0.1:7410/api/status'));
    // 401 (no session) proves the request reached the dashboard instead of the 403 gate.
    expect(res.status).toBe(401);
  });
});
