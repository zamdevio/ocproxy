import {
  createConfigStore,
  loadConfig,
  rotateIfNeeded,
  serviceLogFile,
  serviceStateFile,
  tailscaleIp,
} from '@ocproxy/core';
import { launchArgs } from '../launch';
import { fail, print, show, warn } from '../output';
import { formatUptime, report, stateLabel, style } from '../style';
import { currentTailnetIp, isTailnetAddress, isWildcardHost, needsLoopbackCompanion } from '../tailnet';
import type { CliContext } from '../types';
import { autostartEnabled } from './autostart';
import { findPortOwners, stopInstructions } from './port';
import { conflictLead, detectOcproxySide, otherSide, probeOcproxyHealth } from './side';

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
  /**
   * Why the bind differs from `config.host`: `flag` (explicit --host or a
   * confirmed bind) or `tailscale-direct` — written when a tailnet-IP bind
   * falls back to loopback while Tailscale is down (and kept for legacy
   * pre-v0.6.0 records). Absent on a config-host bind.
   */
  bindReason?: BindReason;
}

export type BindReason = 'tailscale-direct' | 'flag';

/** Bound away from config.host for a reason exposure created (not an explicit --host). */
export function rebindSuggested(record: ServiceRecord | null, configuredHost: string, running: boolean): boolean {
  if (!record || !running || record.host === configuredHost) return false;
  return record.bindReason !== 'flag';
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

export function progress(ctx: CliContext, message: string, level: 'ok' | 'warn' = 'ok'): void {
  if (ctx.opts.json || ctx.opts.quiet) return;
  const color = level === 'warn' ? style.yellow : style.green;
  const tag = `${style.dim('[')}${style.bold(style.cyan('ocproxy'))}${style.dim(']')} ${style.dim('[')}${color(level)}${style.dim(']')}`;
  process.stderr.write(`${tag} ${message}\n`);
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

export function writeService(ctx: CliContext, record: ServiceRecord): void {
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

export async function stopOwner(ctx: CliContext, pid: number): Promise<void> {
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
  const self = detectOcproxySide({ platform, env: process.env });
  const probe =
    (await probeOcproxyHealth((url, init) => ctx.runtime.network.fetch(url, init), '127.0.0.1', port)) ??
    (host !== '127.0.0.1' && host !== 'localhost'
      ? await probeOcproxyHealth((url, init) => ctx.runtime.network.fetch(url, init), host, port)
      : null);
  const other = otherSide(self, probe?.side ?? null);
  const onlyOcproxy = owners.length > 0 && owners.every((owner) => owner.ocproxy);
  const sameSideOcproxy = onlyOcproxy && !other;
  if (sameSideOcproxy && yesFlag(ctx)) {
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
  const lead = conflictLead(port, self, probe);
  if (lead) lines.push(lead);
  if (owners.length === 0) {
    lines.push('the owning process could not be identified');
  }
  for (const owner of owners) {
    const kind = owner.ocproxy ? 'ocproxy' : owner.command || 'another process';
    lines.push(`held by pid ${owner.pid} (${kind})`);
    if (owner.ocproxy) lines.push('this looks like ocproxy, including an older instance');
    else lines.push('this process is not ocproxy, so it was left running');
    if (!other) lines.push(...stopInstructions(platform, owner.pid, port));
  }
  if (owners.length === 0 || other) lines.push(...stopInstructions(platform, null, port));
  if (other) lines.push('--yes only stops an ocproxy it can see on this OS');
  else if (sameSideOcproxy) lines.push('or rerun with --yes to stop that ocproxy process and use this port');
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
    /** Record this port without binding/allocating it (child processes like cloudflared). */
    skipPortClaim?: boolean;
    mode?: 'quick' | 'named';
    bindReason?: BindReason;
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

  // A persisted tailnet-IP bind is dynamic: re-auth can change the address.
  // Resolve the current tailnet IP before binding, and fall back to loopback
  // (with a legacy-style reason) when the tailnet is down so the local
  // dashboard and CLI control routes stay available.
  let bindHost = options.host;
  let bindReason = options.bindReason;
  if (isTailnetAddress(bindHost) && bindReason !== 'flag') {
    const current = await currentTailnetIp(ctx.runtime.process);
    if (current) {
      if (current !== bindHost) {
        try {
          const store = createConfigStore(ctx.configFile, ctx.runtime);
          if (store.get('host') === bindHost) store.set('host', current);
        } catch {
          /* config may be read-only or broken; bind the discovered address anyway */
        }
        bindHost = current;
      }
    } else {
      bindHost = '127.0.0.1';
      bindReason = 'tailscale-direct';
    }
  }

  const port = options.skipPortClaim
    ? options.preferredPort
    : options.exactPort
      ? await claimPort(ctx, options.preferredPort, bindHost)
      : await pickPort(ctx, options.preferredPort, bindHost);
  if (!options.skipPortClaim && needsLoopbackCompanion(bindHost)) {
    if (!(await ctx.runtime.server.isPortAvailable(port, '127.0.0.1'))) {
      await claimPort(ctx, port, '127.0.0.1');
    }
  }
  const entry = ctx.runtime.system.argv[1] ?? 'ocproxy';

  if (options.foreground) {
    const record: ServiceRecord = {
      name,
      pid: ctx.runtime.system.pid,
      port,
      host: bindHost,
      startedAt: ctx.runtime.system.now(),
      entry,
      configFile: options.configFile,
      logFile: logFile(ctx, name),
      mode: options.mode,
      bindReason: bindReason,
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
        ['host', bindHost],
        ['port', String(port)],
        ['url', `http://${bindHost}:${port}`],
        ['log', record.logFile],
      ],
      ctx.opts,
      {
        name,
        state: 'foreground',
        pid: ctx.runtime.system.pid,
        host: bindHost,
        port,
        url: `http://${bindHost}:${port}`,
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
  const configFile = options.configFile ?? ctx.configFile;
  const commandArgs = options.command?.args ?? [
    ...launchArgs(entry, options.entryArgs),
    ...(configFile ? ['--config', configFile] : []),
    '--port',
    String(port),
    '--host',
    bindHost,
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
    host: bindHost,
    startedAt: ctx.runtime.system.now(),
    entry,
    configFile: options.configFile,
    logFile: logFile(ctx, name),
    mode: options.mode,
    bindReason: bindReason,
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
      ['host', bindHost],
      ['port', String(port)],
      ['url', `http://${bindHost}:${port}`],
      ['log', record.logFile],
      ['next', 'ocproxy service logs --follow'],
    ],
    ctx.opts,
    {
      name,
      state: 'running',
      already_running: false,
      pid,
      host: bindHost,
      port,
      url: `http://${bindHost}:${port}`,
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
      // Loopback is always available as a companion listener for specific
      // non-loopback binds, and wildcard binds cover loopback too.
      const probeHost = isWildcardHost(record.host) || needsLoopbackCompanion(record.host) ? '127.0.0.1' : record.host;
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
  const tunnelMode = tunnelRunning ? (tunnel?.mode ?? null) : null;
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
  const tailnetStale =
    name === 'proxy' && isTailnetAddress(configuredHost) && tailscale !== null && tailscale !== configuredHost;
  const directTailnet =
    name === 'proxy' &&
    (isTailnetAddress(configuredHost) ||
      isWildcardHost(configuredHost) ||
      (running && record ? isTailnetAddress(record.host) || isWildcardHost(record.host) : false));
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
    bind_reason: running && record ? (record.bindReason ?? null) : null,
    rebind_suggested: rebindSuggested(record, configuredHost, running) || tailnetStale,
    direct_tailnet: directTailnet,
    tailnet_stale: tailnetStale,
    autostart: name === 'proxy' ? autostartEnabled(ctx) : null,
    tailscale,
    tunnel: name === 'proxy' ? { running: tunnelRunning, mode: tunnelMode, url: tunnelUrl } : null,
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
  if (running && host !== configuredHost) {
    const why =
      payload.bind_reason === 'flag'
        ? 'explicit --host'
        : payload.bind_reason === 'tailscale-direct'
          ? isTailnetAddress(configuredHost)
            ? 'tailnet IP unavailable; local loopback kept'
            : 'opened for the tailnet by pair'
          : 'reason not recorded';
    rows.push([
      'bind',
      payload.rebind_suggested
        ? `${host} (${why}); ocproxy service restart returns it to ${configuredHost}`
        : `${host} (${why})`,
    ]);
  }
  if (name === 'proxy') {
    if (payload.tailnet_stale && tailscale) {
      rows.push([
        'tailnet bind',
        `config ${configuredHost}, current tailnet IP ${tailscale}; run ocproxy pair start --remote tailscale`,
      ]);
    }
    rows.push(
      ['autostart', payload.autostart ? 'on' : 'off'],
      ['tailscale', payload.tailscale ?? 'unavailable'],
      ['tunnel', tunnelRunning ? `${tunnelUrl ?? 'running'}${tunnelMode ? ` (${tunnelMode})` : ''}` : 'stopped'],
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
    if (current.length < offset) offset = 0; // truncated or rotated: restart from the top
    if (current.length <= offset) return;
    process.stdout.write(current.slice(offset));
    offset = current.length;
  }, 1000);
}
