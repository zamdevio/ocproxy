import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet, RuntimeAdapters } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { type BindReason, type ServiceRecord, writeService } from '../service/services';
import { rebindSuggested } from '../service/services';
import type { CliContext } from '../types';
import { tailscaleOff, tailscaleOn, tailscaleState } from './tailscale';

const DNS = 'amf.tn.ts.net';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

type Web = Record<string, { Handlers: Record<string, { Proxy: string }> }>;

/** In-memory tailscale: serve config persists across down/up, edits need a running backend. */
interface Fake {
  ctx: CliContext;
  backend: 'Running' | 'Stopped';
  web: Web;
  runs: string[][];
}

function setup(): Fake {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-ts-'));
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
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify({ port: 7410, host: '127.0.0.1' }));
  fs.chmodSync(configFile, 0o600);

  const fake: Fake = { ctx: {} as CliContext, backend: 'Running', web: {}, runs: [] };
  const ok = (stdout = '') => ({ exitCode: 0, stdout, stderr: '' });
  const stopped = { exitCode: 1, stdout: '', stderr: 'Tailscale is stopped.' };
  const alive = new Set<number>([4242]);
  const rt = createBunRuntimeAdapters();
  const runtime = {
    ...rt,
    process: {
      ...rt.process,
      run: async (_command: string, args: string[]) => {
        fake.runs.push(args);
        const [cmd, sub] = args;
        if (cmd === 'version') return ok('1.106.6');
        if (cmd === 'up') {
          fake.backend = 'Running';
          return ok();
        }
        if (cmd === 'down') {
          fake.backend = 'Stopped';
          return ok();
        }
        if (cmd === 'status')
          return ok(
            JSON.stringify({
              BackendState: fake.backend,
              Self: { HostName: 'amf', DNSName: `${DNS}.`, TailscaleIPs: ['100.64.0.1'] },
            }),
          );
        if (cmd === 'serve' && sub === 'status')
          return ok(
            JSON.stringify(Object.keys(fake.web).length ? { TCP: { 443: { HTTPS: true } }, Web: fake.web } : {}),
          );
        if (cmd === 'serve' && sub === 'reset') {
          if (fake.backend !== 'Running') return stopped;
          fake.web = {};
          return ok();
        }
        if (cmd === 'serve' && args.at(-1) === 'off') {
          if (fake.backend !== 'Running') return stopped;
          const listen = args.find((a) => a.startsWith('--https='))?.split('=')[1] ?? '443';
          const setPath = args.find((a) => a.startsWith('--set-path='))?.split('=')[1] ?? '/';
          const site = fake.web[`${DNS}:${listen}`];
          if (site) {
            delete site.Handlers[setPath];
            if (Object.keys(site.Handlers).length === 0) delete fake.web[`${DNS}:${listen}`];
          }
          return ok();
        }
        return { exitCode: 1, stdout: '', stderr: `unexpected: ${args.join(' ')}` };
      },
      isAlive: (pid: number) => alive.has(pid),
    },
  } as unknown as RuntimeAdapters;
  fake.ctx = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return fake;
}

function serve(fake: Fake, host: string, handlers: Record<string, string>): void {
  fake.web[`${host}:443`] = {
    Handlers: Object.fromEntries(Object.entries(handlers).map(([p, target]) => [p, { Proxy: target }])),
  };
}

function runProxy(fake: Fake, host: string, port = 7410, bindReason?: BindReason): void {
  const record: ServiceRecord = {
    name: 'proxy',
    pid: 4242,
    port,
    host,
    startedAt: Date.now(),
    entry: 'ocproxy',
    logFile: path.join(fake.ctx.paths.logs, 'proxy.log'),
    bindReason,
  };
  writeService(fake.ctx, record);
}

describe('tailscaleOff', () => {
  test("removes only ocproxy's handler, keeps other apps' serve, then disconnects", async () => {
    const fake = setup();
    serve(fake, DNS, { '/': 'http://127.0.0.1:7410', '/grafana': 'http://127.0.0.1:3000' });
    const result = await tailscaleOff(fake.ctx);
    expect(result.serve_removed.map((h) => h.path)).toEqual(['/']);
    expect(result.serve_remaining).toEqual([]);
    expect(fake.web[`${DNS}:443`]?.Handlers['/grafana']).toBeDefined();
    expect(result.tailnet).toBe('down');
    expect(fake.backend).toBe('Stopped');
    expect(fake.runs.some((args) => args.join(' ') === 'serve reset')).toBe(false);
  });

  test('a dormant handler on a stopped tailnet is removed via a brief reconnect', async () => {
    const fake = setup();
    serve(fake, DNS, { '/': 'http://127.0.0.1:7410' });
    fake.backend = 'Stopped';
    const result = await tailscaleOff(fake.ctx);
    expect(result.reconnected).toBe(true);
    expect(result.tailnet).toBe('already down');
    expect(fake.web).toEqual({});
    expect(fake.backend).toBe('Stopped');
  });

  test('a stopped tailnet without ocproxy serve is left alone', async () => {
    const fake = setup();
    fake.backend = 'Stopped';
    const result = await tailscaleOff(fake.ctx);
    expect(result).toMatchObject({ reconnected: false, tailnet: 'already down' });
    expect(fake.runs.some((args) => args[0] === 'up')).toBe(false);
  });

  test('when every handler is ocproxy, reset also clears an old device name', async () => {
    const fake = setup();
    serve(fake, DNS, { '/': 'http://127.0.0.1:7410' });
    serve(fake, 'old-name.tn.ts.net', { '/': 'http://127.0.0.1:7410' });
    const result = await tailscaleOff(fake.ctx);
    expect(result.serve_removed).toHaveLength(2);
    expect(fake.web).toEqual({});
  });

  test('--keep-tailnet removes exposure but stays connected', async () => {
    const fake = setup();
    serve(fake, DNS, { '/': 'http://127.0.0.1:7410' });
    const result = await tailscaleOff(fake.ctx, { keepTailnet: true });
    expect(result.tailnet).toBe('kept');
    expect(fake.backend).toBe('Running');
    expect(fake.web).toEqual({});
  });

  test('suggests a rebind when pairing opened the proxy to all interfaces', async () => {
    const fake = setup();
    runProxy(fake, '0.0.0.0', 7410, 'tailscale-direct');
    const result = await tailscaleOff(fake.ctx);
    expect(result.proxy).toMatchObject({ host: '0.0.0.0', configured_host: '127.0.0.1', rebind_suggested: true });
  });
});

describe('tailscaleOn', () => {
  test('connecting does not re-publish a removed handler', async () => {
    const fake = setup();
    serve(fake, DNS, { '/': 'http://127.0.0.1:7410' });
    await tailscaleOff(fake.ctx);
    const { state } = await tailscaleOn(fake.ctx);
    expect(state.state).toBe('Running');
    expect(state.serve_url).toBeNull();
  });
});

describe('tailscaleState', () => {
  test('flags a stale tailnet-IP bind after re-auth changes the address', async () => {
    const fake = setup();
    fs.writeFileSync(fake.ctx.configFile, JSON.stringify({ port: 7410, host: '100.64.0.2' }), { mode: 0o600 });
    runProxy(fake, '100.64.0.2', 7410);
    const state = await tailscaleState(fake.ctx);
    expect(state.ip).toBe('100.64.0.1');
    expect(state.proxy.configured_host).toBe('100.64.0.2');
    expect(state.proxy.direct_tailnet).toBe(true);
    expect(state.proxy.tailnet_stale).toBe(true);
    expect(state.proxy.rebind_suggested).toBe(true);
  });

  test('reports serve URL, stale names, and a serve/proxy port mismatch', async () => {
    const fake = setup();
    runProxy(fake, '127.0.0.1', 7411);
    serve(fake, DNS, { '/': 'http://127.0.0.1:7410' });
    serve(fake, 'old-name.tn.ts.net', { '/': 'http://127.0.0.1:7410' });
    const state = await tailscaleState(fake.ctx);
    expect(state.serve_url).toBe(`https://${DNS}`);
    expect(state.stale_serve.map((h) => h.host)).toEqual(['old-name.tn.ts.net']);
    expect(state.serve_port).toBe(7410);
    expect(state.serve_matches_port).toBe(false);
  });
});

describe('rebindSuggested', () => {
  const record = (host: string, bindReason?: BindReason) => ({ host, bindReason }) as unknown as ServiceRecord;
  test('pairing and legacy drift rebind; an explicit --host does not', () => {
    expect(rebindSuggested(record('0.0.0.0', 'tailscale-direct'), '127.0.0.1', true)).toBe(true);
    expect(rebindSuggested(record('0.0.0.0'), '127.0.0.1', true)).toBe(true);
    expect(rebindSuggested(record('0.0.0.0', 'flag'), '127.0.0.1', true)).toBe(false);
    expect(rebindSuggested(record('127.0.0.1'), '127.0.0.1', true)).toBe(false);
    expect(rebindSuggested(record('0.0.0.0'), '127.0.0.1', false)).toBe(false);
  });
});
