import { createSocket } from 'node:dgram';
import { loadConfig, rotateIfNeeded, serviceLogFile, serviceStateFile, tailscaleIp } from '@ocproxy/core';
import { autostartEnabled } from './autostart';
import { launchArgs } from './launch';
import { fail, print, show, warn } from './output';
import { findPortOwners, stopInstructions } from './port-owner';
import { formatUptime, report, stateLabel, style } from './style';
import type { CliContext } from './types';

export type ServiceName = 'proxy' | 'cloudflared';

export interface ServiceRecord {
  name: ServiceName;
  pid: number;
  port: number;
  host: string;
  startedAt: number;
  entry: string;
  configFile?: string;
  logFile: string;
  mode?: 'quick' | 'named';
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function stateFile(ctx: CliContext, name: ServiceName): string {
  return serviceStateFile(ctx.runtime, ctx.paths, name);
}

export function logFile(ctx: CliContext, name: ServiceName): string {
  return serviceLogFile(ctx.runtime, ctx.paths, name);
}

/** The current trycloudflare quick-tunnel URL, if cloudflared has printed one. */
export function quickTunnelUrl(ctx: CliContext): string | null {
  try {
    const text = ctx.runtime.fs.readText(logFile(ctx, 'cloudflared'));
    const matches = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/gi);
    return matches ? (matches[matches.length - 1] as string) : null;
  } catch {
    return null;
  }
}

/** Live tunnel URL. Named tunnels report their configured hostname; quick
 *  tunnels report the trycloudflare.com URL cloudflared printed. */
export function liveTunnelUrl(ctx: CliContext): string | null {
  const record = readService(ctx, 'cloudflared');
  if (!isRunning(ctx, record)) return null;
  let cfg: { tunnel?: string; hostname?: string } = {};
  try {
    cfg = ((loadConfig(ctx.configFile, ctx.runtime) as { cloudflared?: { tunnel?: string; hostname?: string } })
      .cloudflared ?? {}) as { tunnel?: string; hostname?: string };
  } catch {
    cfg = {};
  }
  if (record.mode === 'quick') return quickTunnelUrl(ctx);
  if (record.mode === 'named') return cfg.hostname ?? null;
  if (cfg.tunnel) return cfg.hostname ?? null;
  return quickTunnelUrl(ctx);
}

const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Ask a public resolver whether `host` has an address, without touching the local DNS cache. */
function queryPublicA(host: string, server: string): Promise<boolean> {
  return new Promise((resolve) => {
    const labels = host.split('.').filter(Boolean);
    const qname = Buffer.concat([
      ...labels.map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)])),
      Buffer.from([0]),
    ]);
    const header = Buffer.alloc(12);
    header.writeUInt16BE(Math.floor(Math.random() * 65536), 0);
    header.writeUInt16BE(0x0100, 2);
    header.writeUInt16BE(1, 4);
    const question = Buffer.alloc(4);
    question.writeUInt16BE(1, 0);
    question.writeUInt16BE(1, 2);
    const socket = createSocket('udp4');
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 2000);
    socket.once('error', () => finish(false));
    socket.once('message', (msg) => {
      if (msg.length < 8) {
        finish(false);
        return;
      }
      const flags = msg[3] ?? 0;
      finish((flags & 0x0f) === 0 && msg.readUInt16BE(6) > 0);
    });
    socket.send(Buffer.concat([header, qname, question]), 53, server, (err) => {
      if (err) finish(false);
    });
  });
}

async function hostnamePublished(host: string): Promise<boolean> {
  const answers = await Promise.all([queryPublicA(host, '1.1.1.1'), queryPublicA(host, '8.8.8.8')]);
  return answers.some(Boolean);
}

/**
 * Restart the anonymous quick tunnel so Cloudflare issues a new
 * `*.trycloudflare.com` hostname. Named tunnels keep their hostname.
 */
function timingFile(ctx: CliContext): string {
  return ctx.runtime.path.join(ctx.paths.state, 'tunnel-timing.json');
}

function typicalTunnelMs(ctx: CliContext): number {
  try {
    const file = timingFile(ctx);
    if (ctx.runtime.fs.statKind(file) !== 'file') return 12_000;
    const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as { samples?: number[] };
    const samples = (parsed.samples ?? []).filter((value) => Number.isFinite(value) && value > 0);
    if (!samples.length) return 12_000;
    return Math.round(samples.reduce((sum, value) => sum + value, 0) / samples.length);
  } catch {
    return 12_000;
  }
}

function rememberTunnelMs(ctx: CliContext, elapsed: number): void {
  try {
    const file = timingFile(ctx);
    let samples: number[] = [];
    if (ctx.runtime.fs.statKind(file) === 'file') {
      const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as { samples?: number[] };
      samples = parsed.samples ?? [];
    }
    samples = [...samples, elapsed].slice(-8);
    ctx.runtime.fs.mkdirp(ctx.paths.state);
    ctx.runtime.fs.writeText(file, `${JSON.stringify({ samples })}\n`);
  } catch {
    /* timing is advisory */
  }
}

export function progress(ctx: CliContext, message: string, level: 'ok' | 'warn' = 'ok'): void {
  if (ctx.opts.json || ctx.opts.quiet) return;
  const color = level === 'warn' ? style.yellow : style.green;
  const tag = `${style.dim('[')}${style.bold(style.cyan('ocproxy'))}${style.dim(']')} ${style.dim('[')}${color(level)}${style.dim(']')}`;
  process.stderr.write(`${tag} ${message}\n`);
}

const CHECK_BUDGET_MS = 15_000;

async function withinBudget(started: number, work: () => Promise<boolean>): Promise<boolean> {
  return Date.now() - started < CHECK_BUDGET_MS ? work() : false;
}

export interface TunnelWait {
  url: string;
  elapsed_ms: number;
  typical_ms: number;
}

export async function rotateQuickTunnelWait(ctx: CliContext, port: number): Promise<TunnelWait> {
  const previous = quickTunnelUrl(ctx);
  const typical = typicalTunnelMs(ctx);
  const started = Date.now();
  progress(
    ctx,
    `starting quick tunnel on 127.0.0.1:${port}; this usually takes about ${Math.max(1, Math.round(typical / 1000))} seconds`,
  );
  const wasQuiet = ctx.opts.quiet;
  const wasSilent = ctx.opts.silent;
  ctx.opts.quiet = true;
  ctx.opts.silent = true;
  try {
    if (isRunning(ctx, readService(ctx, 'cloudflared'))) {
      await stopService(ctx, 'cloudflared');
    }
    const file = logFile(ctx, 'cloudflared');
    ctx.runtime.fs.mkdirp(ctx.paths.logs);
    ctx.runtime.fs.writeText(file, '');
    await startService(ctx, 'cloudflared', {
      entryArgs: [],
      preferredPort: port,
      host: '127.0.0.1',
      mode: 'quick',
      command: { exec: 'cloudflared', args: ['tunnel', '--url', `http://127.0.0.1:${port}`] },
    });
  } finally {
    ctx.opts.quiet = wasQuiet;
    ctx.opts.silent = wasSilent;
  }
  progress(ctx, 'waiting for the public URL');
  let url: string | null = null;
  for (let i = 0; i < 40; i++) {
    const found = quickTunnelUrl(ctx);
    if (found && found !== previous) {
      url = found;
      break;
    }
    if (i > 0 && i % 4 === 0) {
      progress(ctx, `still waiting for the tunnel URL (${Math.round((Date.now() - started) / 1000)}s)`);
    }
    await sleepMs(500);
  }
  if (!url) fail('tunnel restarted but no new URL appeared yet; run `ocproxy tunnel url`', ctx.opts);

  // Wait until a public resolver sees the new hostname. Looking it up locally
  // before that can cache NXDOMAIN and make the printed URL fail for a while.
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    host = '';
  }
  const checksStarted = Date.now();
  let published = !host;
  if (host) {
    progress(ctx, `waiting for ${host} to resolve`);
    for (let i = 0; Date.now() - checksStarted < CHECK_BUDGET_MS; i++) {
      if (await withinBudget(checksStarted, () => hostnamePublished(host))) {
        published = true;
        break;
      }
      if (i > 0 && i % 3 === 0) {
        progress(ctx, `still waiting for DNS (${Math.round((Date.now() - started) / 1000)}s)`);
      }
      await sleepMs(1000);
    }
  }
  let answered = false;
  if (published) {
    progress(ctx, 'checking that the tunnel answers');
    for (let i = 0; Date.now() - checksStarted < CHECK_BUDGET_MS; i++) {
      try {
        const res = await ctx.runtime.network.fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) });
        if (res.ok) {
          answered = true;
          break;
        }
      } catch {
        /* not resolvable or not routed yet */
      }
      if (i > 0 && i % 3 === 0) {
        progress(ctx, `still waiting for the tunnel to answer (${Math.round((Date.now() - started) / 1000)}s)`);
      }
      await sleepMs(1000);
    }
  }
  if (!published || !answered) {
    progress(
      ctx,
      'DNS or health check stopped after 15 seconds; the tunnel URL is ready and may already be up',
      'warn',
    );
  }
  const elapsed = Date.now() - started;
  rememberTunnelMs(ctx, elapsed);
  progress(ctx, `tunnel ready in ${Math.max(1, Math.round(elapsed / 1000))} seconds`);
  return { url, elapsed_ms: elapsed, typical_ms: typical };
}

/** Wait for a live quick-tunnel URL after cloudflared has already been started. */
export async function waitForLiveTunnel(ctx: CliContext): Promise<TunnelWait> {
  const typical = typicalTunnelMs(ctx);
  const started = Date.now();
  const existing = liveTunnelUrl(ctx);
  if (existing) return { url: existing, elapsed_ms: 0, typical_ms: typical };
  progress(
    ctx,
    `waiting for the tunnel URL; this usually takes about ${Math.max(1, Math.round(typical / 1000))} seconds`,
  );
  let url: string | null = null;
  for (let i = 0; i < 60; i++) {
    url = liveTunnelUrl(ctx);
    if (url) break;
    if (i > 0 && i % 4 === 0) {
      progress(ctx, `still waiting for the tunnel URL (${Math.round((Date.now() - started) / 1000)}s)`);
    }
    await sleepMs(500);
  }
  const elapsed = Date.now() - started;
  if (url) {
    rememberTunnelMs(ctx, elapsed);
    progress(ctx, `tunnel ready in ${Math.max(1, Math.round(elapsed / 1000))} seconds`);
    return { url, elapsed_ms: elapsed, typical_ms: typical };
  }
  return { url: '', elapsed_ms: elapsed, typical_ms: typical };
}

export function readService(ctx: CliContext, name: ServiceName): ServiceRecord | null {
  const file = stateFile(ctx, name);
  if (ctx.runtime.fs.statKind(file) !== 'file') return null;
  try {
    return JSON.parse(ctx.runtime.fs.readText(file)) as ServiceRecord;
  } catch {
    return null;
  }
}

export function isRunning(ctx: CliContext, record: ServiceRecord | null): record is ServiceRecord {
  return Boolean(record) && ctx.runtime.process.isAlive((record as ServiceRecord).pid);
}

function writeService(ctx: CliContext, record: ServiceRecord): void {
  ctx.runtime.fs.mkdirp(ctx.paths.runtime);
  ctx.runtime.fs.writeText(stateFile(ctx, record.name), `${JSON.stringify(record, null, 2)}\n`);
}

export function clearService(ctx: CliContext, name: ServiceName): void {
  const file = stateFile(ctx, name);
  if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.deleteFile(file);
}

export async function pickPort(ctx: CliContext, preferred: number, host: string): Promise<number> {
  for (let port = preferred; port < preferred + 20; port++) {
    if (await ctx.runtime.server.isPortAvailable(port, host)) return port;
  }
  fail(`no free port in ${preferred}-${preferred + 19} on ${host}`, ctx.opts);
}

function yesFlag(ctx: CliContext): boolean {
  return ctx.flags.yes === true || ctx.flags.y === true || ctx.flags.yes === 'true';
}

async function stopOwner(ctx: CliContext, pid: number): Promise<void> {
  ctx.runtime.process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 20; i++) {
    if (!ctx.runtime.process.isAlive(pid)) return;
    await sleep(100);
  }
  ctx.runtime.process.kill(pid, 'SIGKILL');
  await sleep(100);
}

/** Bind the requested proxy port, or fail with the holder and how to free it. */
export async function claimPort(ctx: CliContext, port: number, host: string): Promise<number> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    fail(`port must be an integer between 1 and 65535, got ${port}`, ctx.opts);
  }
  if (await ctx.runtime.server.isPortAvailable(port, host)) return port;

  const owners = await findPortOwners(ctx, port);
  const platform = ctx.runtime.system.platform;
  const onlyOcproxy = owners.length > 0 && owners.every((owner) => owner.ocproxy);
  if (onlyOcproxy && yesFlag(ctx)) {
    for (const owner of owners) {
      warn(`port ${port} is held by ocproxy pid ${owner.pid}; stopping it`, ctx.opts);
      await stopOwner(ctx, owner.pid);
    }
    const recorded = readService(ctx, 'proxy');
    if (recorded && owners.some((owner) => owner.pid === recorded.pid)) clearService(ctx, 'proxy');
    if (await ctx.runtime.server.isPortAvailable(port, host)) return port;
    fail(`port ${port} is still in use after stopping the ocproxy process`, ctx.opts);
  }

  const lines = [`port ${port} on ${host} is already in use`];
  if (owners.length === 0) {
    lines.push('the owning process could not be identified');
  }
  for (const owner of owners) {
    const kind = owner.ocproxy ? 'ocproxy' : owner.command || 'another process';
    lines.push(`held by pid ${owner.pid} (${kind})`);
    if (owner.ocproxy) lines.push('this looks like ocproxy, including an older instance');
    else lines.push('this process is not ocproxy, so it was left running');
    lines.push(...stopInstructions(platform, owner.pid, port));
  }
  if (owners.length === 0) lines.push(...stopInstructions(platform, null, port));
  if (onlyOcproxy) lines.push('or rerun with --yes to stop that ocproxy process and use this port');
  fail(lines.join('\n'), ctx.opts);
}

export async function startService(
  ctx: CliContext,
  name: ServiceName,
  options: {
    entryArgs: string[];
    preferredPort: number;
    host: string;
    foreground?: boolean;
    foregroundRun?: () => void | Promise<void>;
    configFile?: string;
    command?: { exec: string; args: string[] };
    exactPort?: boolean;
    mode?: 'quick' | 'named';
  },
): Promise<void> {
  const existing = readService(ctx, name);
  if (isRunning(ctx, existing)) {
    show(
      name,
      [
        ['state', 'already running'],
        ['pid', String(existing.pid)],
        ['host', existing.host],
        ['port', String(existing.port)],
        ['url', `http://${existing.host}:${existing.port}`],
        ['log', existing.logFile],
        ['next', 'ocproxy service status'],
      ],
      ctx.opts,
      {
        name,
        state: 'running',
        already_running: true,
        pid: existing.pid,
        host: existing.host,
        port: existing.port,
        url: `http://${existing.host}:${existing.port}`,
        log: existing.logFile,
      },
    );
    return;
  }
  clearService(ctx, name);

  const port = options.exactPort
    ? await claimPort(ctx, options.preferredPort, options.host)
    : await pickPort(ctx, options.preferredPort, options.host);
  const entry = ctx.runtime.system.argv[1] ?? 'ocproxy';

  if (options.foreground) {
    const record: ServiceRecord = {
      name,
      pid: ctx.runtime.system.pid,
      port,
      host: options.host,
      startedAt: ctx.runtime.system.now(),
      entry,
      configFile: options.configFile,
      logFile: logFile(ctx, name),
      mode: options.mode,
    };
    writeService(ctx, record);
    const shutdown = () => clearService(ctx, name);
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    show(
      name,
      [
        ['state', 'foreground'],
        ['pid', String(ctx.runtime.system.pid)],
        ['host', options.host],
        ['port', String(port)],
        ['url', `http://${options.host}:${port}`],
        ['log', record.logFile],
      ],
      ctx.opts,
      {
        name,
        state: 'foreground',
        pid: ctx.runtime.system.pid,
        host: options.host,
        port,
        url: `http://${options.host}:${port}`,
        log: record.logFile,
      },
    );
    await options.foregroundRun?.();
    return;
  }

  ctx.runtime.fs.mkdirp(ctx.paths.logs);
  // Keep the previous run's log as .1 (and older copies bounded) instead of
  // growing one file forever; the running process holds the fd, so rotation
  // happens here, at start.
  rotateIfNeeded(ctx.runtime, logFile(ctx, name), { maxBytes: 10 * 1024 * 1024, keep: 2 });
  const exec = options.command?.exec ?? ctx.runtime.system.execPath;
  const commandArgs = options.command?.args ?? [
    ...launchArgs(entry, options.entryArgs),
    '--port',
    String(port),
    '--host',
    options.host,
  ];
  const pid = ctx.runtime.process.spawnDetached(exec, commandArgs, {
    cwd: ctx.runtime.system.cwd(),
    logFile: logFile(ctx, name),
  });
  if (!pid) fail(`could not start ${name}`, ctx.opts);

  const record: ServiceRecord = {
    name,
    pid,
    port,
    host: options.host,
    startedAt: ctx.runtime.system.now(),
    entry,
    configFile: options.configFile,
    logFile: logFile(ctx, name),
    mode: options.mode,
  };
  writeService(ctx, record);

  await sleep(400);
  if (!ctx.runtime.process.isAlive(pid)) {
    clearService(ctx, name);
    fail(`${name} exited during startup; see ${record.logFile}`, ctx.opts);
  }
  show(
    name,
    [
      ['state', 'running'],
      ['pid', String(pid)],
      ['host', options.host],
      ['port', String(port)],
      ['url', `http://${options.host}:${port}`],
      ['log', record.logFile],
      ['next', 'ocproxy service logs --follow'],
    ],
    ctx.opts,
    {
      name,
      state: 'running',
      already_running: false,
      pid,
      host: options.host,
      port,
      url: `http://${options.host}:${port}`,
      log: record.logFile,
    },
  );
}

/** Stop a supervised process without printing status. */
export async function stopServiceQuiet(ctx: CliContext, name: ServiceName): Promise<boolean> {
  const record = readService(ctx, name);
  if (!isRunning(ctx, record)) {
    clearService(ctx, name);
    return false;
  }
  ctx.runtime.process.kill(record.pid, 'SIGTERM');
  for (let i = 0; i < 20; i++) {
    if (!ctx.runtime.process.isAlive(record.pid)) break;
    await sleep(100);
  }
  if (ctx.runtime.process.isAlive(record.pid)) {
    ctx.runtime.process.kill(record.pid, 'SIGKILL');
    await sleep(100);
  }
  clearService(ctx, name);
  return true;
}

export async function stopService(ctx: CliContext, name: ServiceName): Promise<void> {
  const record = readService(ctx, name);
  const previousHost = record?.host ?? null;
  const previousPort = record?.port ?? null;
  if (!isRunning(ctx, record)) {
    clearService(ctx, name);
    show(
      name,
      [
        ['state', 'stopped'],
        ['pid', '-'],
        ['next', 'ocproxy service start'],
      ],
      ctx.opts,
      { name, state: 'stopped', pid: null, host: previousHost, port: previousPort },
    );
    return;
  }
  await stopServiceQuiet(ctx, name);
  show(
    name,
    [
      ['state', 'stopped'],
      ['pid', String(record.pid)],
      ['host', record.host],
      ['port', String(record.port)],
      ['next', 'ocproxy service start'],
    ],
    ctx.opts,
    { name, state: 'stopped', pid: record.pid, host: record.host, port: record.port },
  );
}

export async function serviceStatus(ctx: CliContext, name: ServiceName): Promise<void> {
  const record = readService(ctx, name);
  const running = isRunning(ctx, record);
  let health: string | null = null;
  if (running) {
    try {
      const probeHost =
        record.host === '0.0.0.0' || record.host === '::' || record.host === '[::]' ? '127.0.0.1' : record.host;
      const hostPart = probeHost.includes(':') && !probeHost.startsWith('[') ? `[${probeHost}]` : probeHost;
      const res = await ctx.runtime.network.fetch(new URL('/health', `http://${hostPart}:${record.port}`), {
        signal: AbortSignal.timeout(2000),
      });
      health = `HTTP ${res.status}`;
    } catch {
      health = 'unreachable';
    }
  }
  let configuredHost = '127.0.0.1';
  let configuredPort = 7410;
  let dashboardTailscale = true;
  let dashboardCloudflared = true;
  try {
    const cfg = loadConfig(ctx.configFile, ctx.runtime);
    configuredHost = cfg.host;
    configuredPort = cfg.port;
    dashboardTailscale = cfg.ui?.expose_tailscale !== false && cfg.ui?.expose !== false;
    dashboardCloudflared = cfg.ui?.expose_cloudflared !== false && cfg.ui?.expose !== false;
  } catch {
    /* status still reports the process even if config cannot be read */
  }
  const tunnel = readService(ctx, 'cloudflared');
  const tunnelRunning = isRunning(ctx, tunnel);
  const tunnelUrl = tunnelRunning ? liveTunnelUrl(ctx) : null;
  let tailscale: string | null = null;
  if (name === 'proxy') {
    try {
      tailscale = await tailscaleIp(ctx.runtime.process);
    } catch {
      tailscale = null;
    }
  }
  const uptimeMs = running && record ? Math.max(0, ctx.runtime.system.now() - record.startedAt) : null;
  const host = running && record ? record.host : configuredHost;
  const port = running && record ? record.port : configuredPort;
  const localUrl = `http://${host}:${port}`;
  const payload = {
    name,
    running,
    state: running ? 'running' : 'stopped',
    pid: running && record ? record.pid : null,
    host,
    port,
    url: localUrl,
    health,
    uptime_ms: uptimeMs,
    uptime: uptimeMs === null ? null : formatUptime(record?.startedAt ?? 0, ctx.runtime.system.now()),
    configured_host: configuredHost,
    configured_port: configuredPort,
    autostart: name === 'proxy' ? autostartEnabled(ctx) : null,
    tailscale,
    tunnel: name === 'proxy' ? { running: tunnelRunning, url: tunnelUrl } : null,
    dashboard:
      name === 'proxy'
        ? {
            tailscale: dashboardTailscale ? 'available' : 'blocked',
            cloudflared: dashboardCloudflared ? 'available' : 'blocked',
          }
        : null,
    log: running && record ? record.logFile : logFile(ctx, name),
  };
  if (ctx.opts.json) {
    print(payload, ctx.opts);
    return;
  }
  const rows: Array<[string, string]> = [
    ['state', stateLabel(payload.state)],
    ['pid', payload.pid === null ? '-' : String(payload.pid)],
    ['host', payload.host],
    ['port', String(payload.port)],
    ['url', payload.url],
    ['health', payload.health ?? '-'],
    ['uptime', payload.uptime ?? '-'],
    ['configured', `${payload.configured_host}:${payload.configured_port}`],
  ];
  if (name === 'proxy') {
    rows.push(
      ['autostart', payload.autostart ? 'on' : 'off'],
      ['tailscale', payload.tailscale ?? 'unavailable'],
      ['tunnel', tunnelRunning ? (tunnelUrl ?? 'running') : 'stopped'],
      ['dashboard tailscale', payload.dashboard?.tailscale ?? '-'],
      ['dashboard cloudflared', payload.dashboard?.cloudflared ?? '-'],
    );
  }
  rows.push(['log', payload.log]);
  print(report(name, rows), ctx.opts);
}

export async function logsService(
  ctx: CliContext,
  name: ServiceName,
  options: { follow?: boolean; lines?: number },
): Promise<void> {
  const file = logFile(ctx, name);
  if (ctx.runtime.fs.statKind(file) !== 'file') fail(`no log file yet: ${file}`, ctx.opts);
  const all = ctx.runtime.fs.readText(file).split('\n');
  const tail = all
    .slice(-(options.lines ?? 50))
    .join('\n')
    .trim();
  if (ctx.opts.json && !options.follow) {
    const lines = tail ? tail.split('\n') : [];
    print({ name, file, count: lines.length, lines }, ctx.opts);
  } else if (options.follow || !ctx.opts.json) {
    if (!ctx.opts.quiet) print(`${name}  ${file}`, ctx.opts);
    process.stdout.write(tail ? `${tail}\n` : '(log is empty)\n');
  }
  if (!options.follow) return;

  let offset = ctx.runtime.fs.readText(file).length;
  setInterval(() => {
    const current = ctx.runtime.fs.readText(file);
    if (current.length <= offset) return;
    process.stdout.write(current.slice(offset));
    offset = current.length;
  }, 1000);
}
