import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet, RuntimeAdapters } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { ControlError } from './control';
import { readService, writeService } from './services';
import { ensureTunnel, normalizeHostname, routeTunnelDns, stopTunnel, tunnelState } from './tunnel-control';
import { createTunnelSupervisor } from './tunnel-supervisor';
import type { CliContext } from './types';

const TUNNEL_ID = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

interface Fake {
  ctx: CliContext;
  alive: Set<number>;
  spawned: string[][];
  runs: string[][];
  routeErrors: string[];
  /** Modes whose next spawn exits immediately. */
  failSpawn: Array<'quick' | 'named'>;
  /** Quick spawns left that log a Tunnelstore 429 instead of a URL. */
  rateLimited: number;
}

function setup(options: { named?: boolean; cert?: boolean; credentials?: boolean } = {}): Fake {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-tunnel-'));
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
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      port: 7410,
      ...(options.named ? { cloudflared: { tunnel: 'home', hostname: 'https://oc.example.com', id: TUNNEL_ID } } : {}),
    }),
  );
  fs.chmodSync(configFile, 0o600);
  const cfDir = path.join(home, '.cloudflared');
  fs.mkdirSync(cfDir, { recursive: true });
  if (options.cert !== false) fs.writeFileSync(path.join(cfDir, 'cert.pem'), 'cert');
  if (options.credentials !== false) fs.writeFileSync(path.join(cfDir, `${TUNNEL_ID}.json`), '{}');

  const fake: Fake = {
    ctx: {} as CliContext,
    alive: new Set(),
    spawned: [],
    runs: [],
    routeErrors: [],
    failSpawn: [],
    rateLimited: 0,
  };
  let nextPid = 1000;
  let quickSeq = 0;
  const rt = createBunRuntimeAdapters();
  const runtime = {
    ...rt,
    system: { ...rt.system, homedir: () => home },
    process: {
      ...rt.process,
      run: async (_command: string, args: string[]) => {
        fake.runs.push(args);
        if (args[1] === 'route') {
          const error = fake.routeErrors.shift();
          if (error) return { exitCode: 1, stdout: '', stderr: error };
        }
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      spawnDetached: (_exec: string, args: string[], opts: { logFile: string }) => {
        const pid = nextPid++;
        fake.spawned.push(args);
        const quick = args.includes('--url');
        const failAt = fake.failSpawn.indexOf(quick ? 'quick' : 'named');
        if (failAt >= 0) {
          fake.failSpawn.splice(failAt, 1);
          fs.appendFileSync(opts.logFile, 'ERR failed to start\n');
          return pid;
        }
        fake.alive.add(pid);
        if (quick && fake.rateLimited > 0) {
          fake.rateLimited--;
          fs.appendFileSync(opts.logFile, 'ERR Tunnelstore request failed: 429 Too Many Requests\n');
          return pid;
        }
        quickSeq += quick ? 1 : 0;
        fs.appendFileSync(
          opts.logFile,
          `${quick ? `INF |  https://quick-${quickSeq}.trycloudflare.com  |\n` : ''}INF Registered tunnel connection connIndex=0\n`,
        );
        return pid;
      },
      isAlive: (pid: number) => fake.alive.has(pid),
      kill: (pid: number) => fake.alive.delete(pid),
    },
  } as unknown as RuntimeAdapters;
  fake.ctx = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return fake;
}

function seedRunning(fake: Fake, mode: 'quick' | 'named', pid = 900): void {
  fake.alive.add(pid);
  writeService(fake.ctx, {
    name: 'cloudflared',
    pid,
    port: 7410,
    host: '127.0.0.1',
    startedAt: Date.now(),
    entry: 'cloudflared',
    logFile: path.join(fake.ctx.paths.logs, 'cloudflared.log'),
    mode,
  });
  fs.writeFileSync(
    path.join(fake.ctx.paths.logs, 'cloudflared.log'),
    mode === 'quick' ? 'https://old-quick.trycloudflare.com\n' : 'Registered tunnel connection connIndex=0\n',
  );
}

describe('ensureTunnel', () => {
  test('keeps a healthy named tunnel instead of replacing it with a quick one', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    const result = await ensureTunnel(fake.ctx, { rotate: true });
    expect(result).toMatchObject({ mode: 'named', started: false, url: 'https://oc.example.com', pid: 900 });
    expect(fake.spawned).toHaveLength(0);
    expect(fake.alive.has(900)).toBe(true);
  });

  test('keeps a named tunnel from an older build whose record port is meaningless', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    const file = path.join(fake.ctx.paths.runtime, 'cloudflared.json');
    const legacy = JSON.parse(fs.readFileSync(file, 'utf8'));
    legacy.mode = undefined;
    legacy.port = 7411;
    fs.writeFileSync(file, JSON.stringify(legacy));
    fs.writeFileSync(
      path.join(fake.ctx.paths.runtime, 'cloudflared.yml'),
      'tunnel: x\ningress:\n  - hostname: oc.example.com\n    service: http://127.0.0.1:7410\n',
    );
    const result = await ensureTunnel(fake.ctx, { port: 7410 });
    expect(result).toMatchObject({ started: false, pid: 900 });
  });

  test('restarts a named tunnel that forwards to a different port', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    fs.writeFileSync(
      path.join(fake.ctx.paths.runtime, 'cloudflared.yml'),
      'tunnel: x\ningress:\n  - hostname: oc.example.com\n    service: http://127.0.0.1:9999\n',
    );
    const result = await ensureTunnel(fake.ctx, { port: 7410 });
    expect(result).toMatchObject({ started: true, mode: 'named' });
  });

  test('replaces a running quick tunnel with the configured named one', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'quick');
    const result = await ensureTunnel(fake.ctx);
    expect(result).toMatchObject({ mode: 'named', started: true, url: 'https://oc.example.com', connected: true });
    expect(fake.alive.has(900)).toBe(false);
    expect(fake.spawned[0]).toContain('run');
    expect(readService(fake.ctx, 'cloudflared')?.mode).toBe('named');
    const yml = fs.readFileSync(path.join(fake.ctx.paths.runtime, 'cloudflared.yml'), 'utf8');
    expect(yml).toContain(`credentials-file: ${path.join(fake.ctx.runtime.system.homedir(), '.cloudflared')}`);
    expect(yml).toContain('service: http://127.0.0.1:7410');
  });

  test('quick rotate issues a new URL and ignores the stale one in the old log', async () => {
    const fake = setup();
    seedRunning(fake, 'quick');
    const result = await ensureTunnel(fake.ctx, { rotate: true });
    expect(result).toMatchObject({
      mode: 'quick',
      started: true,
      rotated: true,
      url: 'https://quick-1.trycloudflare.com',
    });
    expect(fake.alive.has(900)).toBe(false);
  });

  test('forceQuick runs a quick tunnel even when a named one is configured', async () => {
    const fake = setup({ named: true });
    const result = await ensureTunnel(fake.ctx, { forceQuick: true });
    expect(result.mode).toBe('quick');
    expect(fake.spawned[0]).toContain('--url');
  });

  test('a broken named setup fails before touching the running tunnel', async () => {
    const fake = setup({ named: true, cert: false });
    seedRunning(fake, 'quick');
    await expect(ensureTunnel(fake.ctx)).rejects.toBeInstanceOf(ControlError);
    expect(fake.alive.has(900)).toBe(true);
    expect(fake.spawned).toHaveLength(0);
  });

  test('a failed switch to quick brings the named tunnel back', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    fake.failSpawn.push('quick');
    await expect(ensureTunnel(fake.ctx, { forceQuick: true })).rejects.toThrow(
      /exited during startup.*restored the previous named tunnel/,
    );
    const record = readService(fake.ctx, 'cloudflared');
    expect(record?.mode).toBe('named');
    expect(fake.alive.has(record?.pid ?? -1)).toBe(true);
    expect(fake.spawned.at(-1)).toContain('run');
  });

  test('reports when the restore fails too', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    fake.failSpawn.push('quick', 'named');
    await expect(ensureTunnel(fake.ctx, { forceQuick: true })).rejects.toThrow(
      /restoring the previous named tunnel also failed/,
    );
    expect(readService(fake.ctx, 'cloudflared')).toBeNull();
  });

  test('a failed first start has nothing to restore', async () => {
    const fake = setup();
    fake.failSpawn.push('quick');
    await expect(ensureTunnel(fake.ctx)).rejects.toThrow(/^cloudflared exited during startup: ERR failed to start$/);
    expect(fake.spawned).toHaveLength(1);
  });

  test('retries a rate-limited quick tunnel, then succeeds', async () => {
    const fake = setup();
    fake.rateLimited = 1;
    const result = await ensureTunnel(fake.ctx, { quickRetryMs: [1] });
    expect(result).toMatchObject({ mode: 'quick', url: 'https://quick-1.trycloudflare.com' });
    expect(fake.spawned).toHaveLength(2);
    expect(fake.alive.size).toBe(1);
  });

  test('gives up after the retries and restores the named tunnel', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    fake.rateLimited = 3;
    await expect(ensureTunnel(fake.ctx, { forceQuick: true, quickRetryMs: [1] })).rejects.toThrow(
      /rate-limited.*restored the previous named tunnel/,
    );
    expect(readService(fake.ctx, 'cloudflared')?.mode).toBe('named');
  });

  test('a rate-limited first start leaves no cloudflared behind', async () => {
    const fake = setup();
    fake.rateLimited = 2;
    await expect(ensureTunnel(fake.ctx, { quickRetryMs: [1] })).rejects.toThrow(/rate-limited/);
    expect(fake.alive.size).toBe(0);
  });

  test('missing credentials file is reported, not run blind', async () => {
    const fake = setup({ named: true, credentials: false });
    await expect(ensureTunnel(fake.ctx)).rejects.toThrow(/credentials/);
  });
});

describe('tunnelState', () => {
  test('reports mode, configured mode, and connectors', () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    expect(tunnelState(fake.ctx)).toMatchObject({
      running: true,
      mode: 'named',
      configured_mode: 'named',
      url: 'https://oc.example.com',
      connections: 1,
    });
  });

  test('stopped named tunnel still reports its stable hostname', () => {
    const fake = setup({ named: true });
    expect(tunnelState(fake.ctx)).toMatchObject({ running: false, mode: null, url: 'https://oc.example.com' });
  });
});

describe('routeTunnelDns', () => {
  test('retries with --overwrite-dns only on the exact conflict', async () => {
    const fake = setup({ named: true });
    fake.routeErrors.push('An A, AAAA, or CNAME record with that host already exists');
    const routed = await routeTunnelDns(fake.ctx);
    expect(routed).toEqual({ hostname: 'oc.example.com', tunnel: 'home', overwritten: true });
    expect(fake.runs.at(-1)).toContain('--overwrite-dns');
  });

  test('other failures surface as ControlError', async () => {
    const fake = setup({ named: true });
    fake.routeErrors.push('zone not found');
    await expect(routeTunnelDns(fake.ctx)).rejects.toThrow('zone not found');
  });
});

describe('normalizeHostname', () => {
  test('accepts bare hosts and URLs, rejects IPs and labels', () => {
    expect(normalizeHostname('oc.example.com')).toBe('https://oc.example.com');
    expect(normalizeHostname('https://oc.example.com/path')).toBe('https://oc.example.com');
    expect(() => normalizeHostname('10.0.0.1')).toThrow(ControlError);
    expect(() => normalizeHostname('localhost')).toThrow(ControlError);
  });
});

describe('tunnel supervisor', () => {
  const quietLog = () => {};

  test('restarts a tunnel that died while the service runs, after two sightings', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    const supervisor = createTunnelSupervisor(fake.ctx, { log: quietLog });
    expect(await supervisor.tick()).toBe('idle');
    fake.alive.delete(900);
    expect(await supervisor.tick()).toBe('suspect');
    expect(fake.spawned).toHaveLength(0);
    expect(await supervisor.tick()).toBe('restarted');
    const record = readService(fake.ctx, 'cloudflared');
    expect(record?.mode).toBe('named');
    expect(fake.alive.has(record?.pid ?? -1)).toBe(true);
  });

  test('a record that was never seen alive is stale and never restarted', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    fake.alive.delete(900);
    const supervisor = createTunnelSupervisor(fake.ctx, { log: quietLog });
    expect(await supervisor.tick()).toBe('idle');
    expect(await supervisor.tick()).toBe('idle');
    expect(fake.spawned).toHaveLength(0);
  });

  test('a deliberate stop clears the record, so nothing restarts', async () => {
    const fake = setup();
    seedRunning(fake, 'quick');
    const supervisor = createTunnelSupervisor(fake.ctx, { log: quietLog });
    await stopTunnel(fake.ctx);
    expect(await supervisor.tick()).toBe('idle');
    expect(await supervisor.tick()).toBe('idle');
    expect(fake.spawned).toHaveLength(0);
  });

  test('keeps the quick mode even when a named tunnel is configured', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'quick');
    const supervisor = createTunnelSupervisor(fake.ctx, { log: quietLog });
    await supervisor.tick();
    fake.alive.delete(900);
    await supervisor.tick();
    expect(await supervisor.tick()).toBe('restarted');
    expect(fake.spawned[0]).toContain('--url');
  });

  test('gives up after the restart cap', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    const lines: string[] = [];
    const supervisor = createTunnelSupervisor(fake.ctx, { maxRestarts: 1, log: (line) => lines.push(line) });
    await supervisor.tick();
    fake.alive.delete(900);
    await supervisor.tick();
    expect(await supervisor.tick()).toBe('restarted');
    await supervisor.tick();
    fake.alive.delete(readService(fake.ctx, 'cloudflared')?.pid ?? -1);
    await supervisor.tick();
    expect(await supervisor.tick()).toBe('capped');
    expect(readService(fake.ctx, 'cloudflared')).toBeNull();
    expect(lines.at(-1)).toContain('not restarting');
  });

  test('a failed restart clears the record and is logged', async () => {
    const fake = setup({ named: true });
    seedRunning(fake, 'named');
    const lines: string[] = [];
    const supervisor = createTunnelSupervisor(fake.ctx, { log: (line) => lines.push(line) });
    await supervisor.tick();
    fake.alive.delete(900);
    fake.failSpawn.push('named');
    await supervisor.tick();
    expect(await supervisor.tick()).toBe('failed');
    expect(readService(fake.ctx, 'cloudflared')).toBeNull();
    expect(lines.at(-1)).toContain('restart failed');
  });
});
