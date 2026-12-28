import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet, RuntimeAdapters } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { type DnsRecord, parseCertToken } from './cloudflare-api';
import { revokeHostSessions } from './session-control';
import { previewTunnelRoute, replacedTunnelHost, routeTunnelDns, useTunnel } from './tunnel-hostname';
import type { CliContext } from './types';

const TUNNEL_ID = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0';
const TARGET = `${TUNNEL_ID}.cfargotunnel.com`;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function certPem(): string {
  const token = btoa(JSON.stringify({ zoneID: 'zone1', accountID: 'acct1', apiToken: 'test-token' }));
  return `-----BEGIN ARGO TUNNEL TOKEN-----\n${token}\n-----END ARGO TUNNEL TOKEN-----\n`;
}

interface Fake {
  ctx: CliContext;
  runs: string[][];
  routeErrors: string[];
  records: Record<string, DnsRecord[]>;
  apiCalls: string[];
}

function setup(options: { token?: boolean; hostname?: string } = {}): Fake {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-hostname-'));
  dirs.push(home);
  const paths: PathSet = {
    config: home,
    data: path.join(home, 'data'),
    state: path.join(home, 'state'),
    cache: path.join(home, 'cache'),
    logs: path.join(home, 'logs'),
    runtime: path.join(home, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(home, 'config.json');
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      port: 7410,
      cloudflared: { tunnel: 'home', hostname: `https://${options.hostname ?? 'oc.example.com'}`, id: TUNNEL_ID },
    }),
    { mode: 0o600 },
  );
  const cfDir = path.join(home, '.cloudflared');
  fs.mkdirSync(cfDir, { recursive: true });
  fs.writeFileSync(path.join(cfDir, 'cert.pem'), options.token === false ? 'legacy cert' : certPem());

  const fake: Fake = { ctx: {} as CliContext, runs: [], routeErrors: [], records: {}, apiCalls: [] };
  const ok = (result: unknown) => new Response(JSON.stringify({ success: true, result, errors: [] }));
  const rt = createBunRuntimeAdapters();
  const runtime = {
    ...rt,
    system: { ...rt.system, homedir: () => home },
    network: {
      ...rt.network,
      fetch: async (input: string, init?: RequestInit) => {
        const url = new URL(input);
        fake.apiCalls.push(`${url.pathname}${url.search}`);
        if (new Headers(init?.headers).get('authorization') !== 'Bearer test-token') {
          return new Response(JSON.stringify({ success: false, errors: [{ message: 'bad token' }] }), { status: 403 });
        }
        if (url.pathname === '/client/v4/zones/zone1') return ok({ id: 'zone1', name: 'example.com' });
        if (url.pathname === '/client/v4/zones') {
          return ok([
            { id: 'zone1', name: 'example.com' },
            { id: 'zone2', name: 'other.dev' },
          ]);
        }
        if (url.pathname === '/client/v4/zones/zone1/dns_records') {
          return ok(fake.records[url.searchParams.get('name') ?? ''] ?? []);
        }
        return new Response(JSON.stringify({ success: false, errors: [{ message: 'not found' }] }), { status: 404 });
      },
    },
    process: {
      ...rt.process,
      run: async (_command: string, args: string[]) => {
        fake.runs.push(args);
        if (args[1] === 'info') return { exitCode: 0, stdout: `ID: ${TUNNEL_ID}\n`, stderr: '' };
        if (args[1] === 'route') {
          const error = fake.routeErrors.shift();
          if (error) return { exitCode: 1, stdout: '', stderr: error };
        }
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      isAlive: () => false,
    },
  } as unknown as RuntimeAdapters;
  fake.ctx = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return fake;
}

const routeRuns = (fake: Fake) => fake.runs.filter((args) => args[1] === 'route');

describe('cert token', () => {
  test('parses the login token and rejects anything else', () => {
    expect(parseCertToken(certPem())).toEqual({ zoneId: 'zone1', accountId: 'acct1', apiToken: 'test-token' });
    expect(parseCertToken('-----BEGIN ARGO TUNNEL TOKEN-----\nnot base64 json\n-----END ARGO TUNNEL TOKEN-----')).toBe(
      null,
    );
    expect(parseCertToken('legacy cert')).toBe(null);
  });
});

describe('route preview', () => {
  test('a free hostname in the login zone is created', async () => {
    const fake = setup();
    const preview = await previewTunnelRoute(fake.ctx);
    expect(preview).toMatchObject({ action: 'create', zone: 'example.com', in_zone: true, target: TARGET });
    expect(routeRuns(fake)).toEqual([]);
  });

  test('a record already pointing at the tunnel is left alone', async () => {
    const fake = setup();
    fake.records['oc.example.com'] = [{ type: 'CNAME', name: 'oc.example.com', content: TARGET, proxied: true }];
    const routed = await routeTunnelDns(fake.ctx);
    expect(routed).toMatchObject({ unchanged: true, overwritten: false });
    expect(routeRuns(fake)).toEqual([]);
  });

  test('a record pointing elsewhere needs force, and the error names it', async () => {
    const fake = setup();
    fake.records['oc.example.com'] = [{ type: 'A', name: 'oc.example.com', content: '203.0.113.7', proxied: false }];
    expect((await previewTunnelRoute(fake.ctx)).action).toBe('overwrite');
    await expect(routeTunnelDns(fake.ctx)).rejects.toThrow('A 203.0.113.7; re-run with --force');
    expect(routeRuns(fake)).toEqual([]);
    const routed = await routeTunnelDns(fake.ctx, { force: true });
    expect(routed.overwritten).toBe(true);
    expect(routeRuns(fake).at(-1)).toContain('--overwrite-dns');
  });

  test('a hostname outside the login zone is refused with the zone to log in to', async () => {
    const fake = setup({ hostname: 'oc.other.dev' });
    const preview = await previewTunnelRoute(fake.ctx);
    expect(preview).toMatchObject({ action: 'blocked', in_zone: false, zone: 'example.com' });
    expect(preview.detail).toContain('pick other.dev');
    await expect(routeTunnelDns(fake.ctx, { force: true })).rejects.toThrow('other.dev');
    expect(routeRuns(fake)).toEqual([]);
  });

  test('without an API token the route still runs, and a conflict asks for force', async () => {
    const fake = setup({ token: false });
    expect(await previewTunnelRoute(fake.ctx)).toMatchObject({ action: 'unknown', in_zone: null });
    expect(fake.apiCalls).toEqual([]);
    fake.routeErrors.push('An A, AAAA, or CNAME record with that host already exists');
    await expect(routeTunnelDns(fake.ctx)).rejects.toThrow('--force');
    expect(routeRuns(fake)).toHaveLength(1);
    expect(routeRuns(fake)[0]).not.toContain('--overwrite-dns');
  });

  test('other cloudflared failures surface as they are', async () => {
    const fake = setup({ token: false });
    fake.routeErrors.push('zone not found');
    await expect(routeTunnelDns(fake.ctx)).rejects.toThrow('zone not found');
  });
});

describe('useTunnel', () => {
  test('refuses a hostname outside the login zone without saving it', async () => {
    const fake = setup();
    await expect(useTunnel(fake.ctx, 'home', 'proxy.elsewhere.org')).rejects.toThrow('not in example.com');
    expect(JSON.parse(fs.readFileSync(fake.ctx.configFile, 'utf8')).cloudflared.hostname).toBe(
      'https://oc.example.com',
    );
  });

  test('saves an in-zone hostname and reports the previous selection', async () => {
    const fake = setup();
    const selection = await useTunnel(fake.ctx, 'work', 'dash.example.com');
    expect(selection.zone).toMatchObject({ ok: true, zone: 'example.com' });
    expect(selection.config).toMatchObject({ tunnel: 'work', hostname: 'https://dash.example.com' });
    expect(selection.previous).toMatchObject({ tunnel: 'home', hostname: 'https://oc.example.com' });
  });

  test('without an API token the zone is reported as not checked', async () => {
    const fake = setup({ token: false });
    const selection = await useTunnel(fake.ctx, 'home', 'dash.example.com');
    expect(selection.zone?.ok).toBe(null);
    expect(selection.config.hostname).toBe('https://dash.example.com');
  });
});

describe('tunnel switch sessions', () => {
  test('names the previous host only when the tunnel or hostname changed', () => {
    const home = { tunnel: 'home', hostname: 'https://oc.example.com' };
    expect(replacedTunnelHost(home, { ...home })).toBe(null);
    expect(replacedTunnelHost(home, { tunnel: 'home', hostname: 'https://dash.example.com' })).toBe('oc.example.com');
    expect(replacedTunnelHost(home, { tunnel: 'work', hostname: 'https://oc.example.com' })).toBe('oc.example.com');
    expect(replacedTunnelHost(home, {})).toBe('oc.example.com');
    expect(replacedTunnelHost({}, home)).toBe('*.trycloudflare.com');
    expect(replacedTunnelHost({}, {})).toBe(null);
    expect(replacedTunnelHost({ tunnel: 'home' }, { tunnel: 'work' })).toBe(null);
  });

  test('with the service stopped, stored sessions on the old host are dropped', async () => {
    const fake = setup();
    const file = path.join(fake.ctx.paths.state, 'sessions.json');
    const row = (hash: string, host: string) => ({ hash, publicId: hash, csrf: 'c', created: 1, seen: 1, host });
    fs.writeFileSync(
      file,
      JSON.stringify({
        sessions: [row('a', 'oc.example.com'), row('b', '127.0.0.1'), row('c', 'x-y.trycloudflare.com')],
      }),
    );
    expect(await revokeHostSessions(fake.ctx, 'oc.example.com')).toBe(1);
    expect(await revokeHostSessions(fake.ctx, '*.trycloudflare.com')).toBe(1);
    const left = JSON.parse(fs.readFileSync(file, 'utf8')).sessions.map((s: { hash: string }) => s.hash);
    expect(left).toEqual(['b']);
  });
});
