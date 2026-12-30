import { createSocket } from 'node:dgram';
import { cloudflaredVersion, createConfigStore, loadConfig, rotateIfNeeded } from '@ocproxy/core';
import { ControlError } from '../control';
import {
  type ServiceRecord,
  clearService,
  isRunning,
  logFile,
  progress,
  quickTunnelUrl,
  readService,
  stopServiceQuiet,
  writeService,
} from '../service/services';
import type { CliContext } from '../types';

/**
 * Cloudflared lifecycle shared by `ocproxy tunnel`, `ocproxy pair`, and the
 * dashboard API. Nothing here prints results or exits the process: callers
 * render the outcome, and failures surface as `ControlError` so the
 * long-running service can answer 400 instead of dying.
 */

export type TunnelMode = 'quick' | 'named';

export interface TunnelConfig {
  tunnel?: string;
  hostname?: string;
  id?: string;
  route?: string;
}

export interface TunnelState {
  running: boolean;
  pid: number | null;
  /** Mode of the running process; null when stopped. */
  mode: TunnelMode | null;
  /** Mode `start` would use: named when a tunnel is configured. */
  configured_mode: TunnelMode;
  url: string | null;
  port: number;
  tunnel: string | null;
  hostname: string | null;
  id: string | null;
  connections: number;
}

export interface TunnelStart {
  mode: TunnelMode;
  url: string | null;
  pid: number | null;
  port: number;
  started: boolean;
  rotated: boolean;
  connected: boolean;
  elapsed_ms: number;
  typical_ms: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class QuickRateLimited extends ControlError {
  constructor() {
    super('Cloudflare rate-limited quick tunnel creation (429); wait a minute or use a named tunnel');
  }
}

/** Waits before retrying a rate-limited quick tunnel; Cloudflare's window is about a minute. */
const QUICK_RETRY_MS = [5_000, 15_000];

/** Throws rather than defaulting: an unreadable config must not silently mean "quick". */
export function tunnelConfig(ctx: CliContext): TunnelConfig {
  try {
    return (createConfigStore(ctx.configFile, ctx.runtime).read().cloudflared ?? {}) as TunnelConfig;
  } catch (e) {
    throw new ControlError(String((e as Error).message));
  }
}

export function saveTunnelConfig(ctx: CliContext, value: TunnelConfig | null): TunnelConfig {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  store.update((draft) => {
    draft.cloudflared = value === null ? undefined : { ...draft.cloudflared, ...value };
  });
  return (store.read().cloudflared ?? {}) as TunnelConfig;
}

/** Port of the running proxy, else the configured one. */
export function proxyPortOf(ctx: CliContext): number {
  const proxy = readService(ctx, 'proxy');
  if (isRunning(ctx, proxy)) return proxy.port;
  try {
    return loadConfig(ctx.configFile, ctx.runtime).port ?? 7410;
  } catch {
    return 7410;
  }
}

/** Bare `host[:port]` from a URL or hostname; undefined when unparseable. */
export function hostnameOf(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value.includes('://') ? value : `https://${value}`).host || undefined;
  } catch {
    return undefined;
  }
}

/** Normalize user input to `https://host`; rejects paths, IPs, and bare labels. */
export function normalizeHostname(value: string): string {
  const host = hostnameOf(value.trim());
  if (!host || !host.includes('.') || /^[\d.]+(:\d+)?$/.test(host) || host.includes(':')) {
    throw new ControlError(`hostname must be a domain like proxy.example.com, got ${JSON.stringify(value)}`);
  }
  return `https://${host}`;
}

export async function resolveTunnelId(ctx: CliContext, name: string): Promise<string | null> {
  try {
    const info = await ctx.runtime.process.run('cloudflared', ['tunnel', 'info', name], { timeoutMs: 15_000 });
    const match = info.stdout.match(/ID:\s*([0-9a-f-]{36})/i);
    if (match?.[1]) return match[1];
  } catch {
    /* fall through to list */
  }
  try {
    const list = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 15_000 });
    for (const line of list.stdout.split('\n')) {
      const parts = line.trim().split(/\s+/);
      const candidate = parts[0];
      if (parts[1] === name && candidate && /^[0-9a-f-]{36}$/i.test(candidate)) return candidate;
    }
  } catch {
    /* unresolved */
  }
  return null;
}

export function certPath(ctx: CliContext): string {
  return ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', 'cert.pem');
}

function readLog(ctx: CliContext): string {
  try {
    return ctx.runtime.fs.readText(logFile(ctx, 'cloudflared'));
  } catch {
    return '';
  }
}

/** Live connector count from the current run's log (named and quick). */
function connectionCount(ctx: CliContext): number {
  const text = readLog(ctx);
  const registered = new Set(
    [...text.matchAll(/Registered tunnel connection connIndex=(\d+)/g)].map((match) => match[1]),
  );
  return registered.size;
}

export function tunnelState(ctx: CliContext): TunnelState {
  const cfg = tunnelConfig(ctx);
  const record = readService(ctx, 'cloudflared');
  const running = isRunning(ctx, record);
  const configured: TunnelMode = cfg.tunnel ? 'named' : 'quick';
  const mode: TunnelMode | null = running ? (record.mode ?? configured) : null;
  let url: string | null = null;
  if (running) url = mode === 'named' ? (cfg.hostname ?? null) : quickTunnelUrl(ctx);
  else if (cfg.tunnel) url = cfg.hostname ?? null;
  return {
    running,
    pid: running ? record.pid : null,
    mode,
    configured_mode: configured,
    url,
    port: proxyPortOf(ctx),
    tunnel: cfg.tunnel ?? null,
    hostname: cfg.hostname ?? null,
    id: cfg.id ?? null,
    connections: running ? connectionCount(ctx) : 0,
  };
}

function timingFile(ctx: CliContext): string {
  return ctx.runtime.path.join(ctx.paths.state, 'tunnel-timing.json');
}

export function typicalTunnelMs(ctx: CliContext): number {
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
      samples = (JSON.parse(ctx.runtime.fs.readText(file)) as { samples?: number[] }).samples ?? [];
    }
    ctx.runtime.fs.mkdirp(ctx.paths.state);
    ctx.runtime.fs.writeText(file, `${JSON.stringify({ samples: [...samples, elapsed].slice(-8) })}\n`);
  } catch {
    /* timing is advisory */
  }
}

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

const CHECK_BUDGET_MS = 15_000;

/**
 * Wait until a fresh quick-tunnel hostname resolves publicly and answers
 * `/health`. Looking it up locally first can cache NXDOMAIN for minutes.
 */
async function waitPublished(ctx: CliContext, url: string, started: number): Promise<void> {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return;
  }
  const checksStarted = Date.now();
  let published = false;
  progress(ctx, `waiting for ${host} to resolve`);
  for (let i = 0; Date.now() - checksStarted < CHECK_BUDGET_MS; i++) {
    if (await hostnamePublished(host)) {
      published = true;
      break;
    }
    if (i > 0 && i % 3 === 0) progress(ctx, `still waiting for DNS (${Math.round((Date.now() - started) / 1000)}s)`);
    await sleep(1000);
  }
  let answered = false;
  if (published) {
    progress(ctx, 'checking that the tunnel answers');
    while (Date.now() - checksStarted < CHECK_BUDGET_MS) {
      try {
        const res = await ctx.runtime.network.fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) });
        if (res.ok) {
          answered = true;
          break;
        }
      } catch {
        /* not routed yet */
      }
      await sleep(1000);
    }
  }
  if (!published || !answered) {
    progress(ctx, 'DNS or health check stopped after 15 seconds; the URL may already be up', 'warn');
  }
}

/** Poll the current run's log for a trycloudflare URL. */
async function waitQuickUrl(ctx: CliContext, started: number): Promise<string | null> {
  for (let i = 0; i < 60; i++) {
    const url = quickTunnelUrl(ctx);
    if (url) return url;
    if (/Tunnelstore request failed|429 Too Many Requests/i.test(readLog(ctx))) {
      throw new QuickRateLimited();
    }
    if (i > 0 && i % 4 === 0) {
      progress(ctx, `still waiting for the tunnel URL (${Math.round((Date.now() - started) / 1000)}s)`);
    }
    await sleep(500);
  }
  return null;
}

/** Poll the current run's log until cloudflared registers a connection. */
async function waitConnected(ctx: CliContext, pid: number): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    if (connectionCount(ctx) > 0) return true;
    if (!ctx.runtime.process.isAlive(pid)) return false;
    await sleep(500);
  }
  return false;
}

/** The yml a named tunnel runs with; written on every start so port changes apply. */
function writeNamedConfig(ctx: CliContext, cfg: TunnelConfig, port: number): string {
  const host = hostnameOf(cfg.hostname);
  if (!cfg.tunnel || !host)
    throw new ControlError('named tunnel needs a hostname: ocproxy tunnel use NAME --hostname URL');
  const credentials = cfg.id
    ? ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', `${cfg.id}.json`)
    : null;
  if (credentials && ctx.runtime.fs.statKind(credentials) !== 'file') {
    throw new ControlError(
      `credentials for tunnel ${cfg.tunnel} are missing (${credentials}); run ocproxy tunnel login`,
    );
  }
  const yml = [
    `tunnel: ${cfg.id ?? cfg.tunnel}`,
    ...(credentials ? [`credentials-file: ${credentials}`] : []),
    'ingress:',
    `  - hostname: ${host}`,
    `    service: http://127.0.0.1:${port}`,
    '  - service: http_status:404',
    '',
  ].join('\n');
  const ymlPath = ctx.runtime.path.join(ctx.paths.runtime, 'cloudflared.yml');
  ctx.runtime.fs.mkdirp(ctx.paths.runtime);
  ctx.runtime.fs.writeText(ymlPath, yml);
  return ymlPath;
}

/**
 * Local port a running cloudflared forwards to. Named tunnels read it from
 * the yml they run with. Records written before modes were tracked stored a
 * meaningless picked port, so an untagged quick record reports null (unknown).
 */
function targetPortOf(ctx: CliContext, record: ServiceRecord, mode: TunnelMode): number | null {
  if (mode === 'named') {
    try {
      const yml = ctx.runtime.fs.readText(ctx.runtime.path.join(ctx.paths.runtime, 'cloudflared.yml'));
      const match = yml.match(/service:\s*http:\/\/127\.0\.0\.1:(\d+)/);
      if (match?.[1]) return Number(match[1]);
    } catch {
      /* fall back to the record */
    }
  }
  return record.mode ? record.port : null;
}

/** Arguments for the cloudflared process of a mode; named resolves the id first. */
export async function tunnelCommandArgs(ctx: CliContext, mode: TunnelMode, port: number): Promise<string[]> {
  if (mode === 'quick') return ['tunnel', '--url', `http://127.0.0.1:${port}`];
  let cfg = tunnelConfig(ctx);
  if (!cfg.tunnel) throw new ControlError('no named tunnel configured: ocproxy tunnel use NAME --hostname URL');
  if (ctx.runtime.fs.statKind(certPath(ctx)) !== 'file') {
    throw new ControlError('not logged in to Cloudflare: run ocproxy tunnel login');
  }
  if (!cfg.id) {
    const id = await resolveTunnelId(ctx, cfg.tunnel);
    if (id) cfg = saveTunnelConfig(ctx, { id });
  }
  return ['tunnel', '--config', writeNamedConfig(ctx, cfg, port), 'run'];
}

/** Keep the previous run's log as `.1` and start the new run on an empty file. */
export function freshTunnelLog(ctx: CliContext): void {
  const file = logFile(ctx, 'cloudflared');
  ctx.runtime.fs.mkdirp(ctx.paths.logs);
  rotateIfNeeded(ctx.runtime, file, { maxBytes: 1, keep: 2 });
  ctx.runtime.fs.writeText(file, '');
}

async function spawnTunnel(ctx: CliContext, mode: TunnelMode, port: number): Promise<ServiceRecord> {
  const args = await tunnelCommandArgs(ctx, mode, port);
  freshTunnelLog(ctx);
  clearService(ctx, 'cloudflared');
  const pid = ctx.runtime.process.spawnDetached('cloudflared', args, {
    cwd: ctx.runtime.system.cwd(),
    logFile: logFile(ctx, 'cloudflared'),
  });
  if (!pid) throw new ControlError('could not start cloudflared (is it installed? ocproxy cloudflare install)');
  const record: ServiceRecord = {
    name: 'cloudflared',
    pid,
    port,
    host: '127.0.0.1',
    startedAt: ctx.runtime.system.now(),
    entry: 'cloudflared',
    logFile: logFile(ctx, 'cloudflared'),
    mode,
  };
  writeService(ctx, record);
  await sleep(400);
  if (!ctx.runtime.process.isAlive(pid)) {
    clearService(ctx, 'cloudflared');
    const tail = readLog(ctx).trim().split('\n').slice(-3).join(' | ');
    throw new ControlError(`cloudflared exited during startup${tail ? `: ${tail}` : ''}`);
  }
  return record;
}

/**
 * Bring back the tunnel a failed start replaced. A quick tunnel comes back
 * with a new hostname; a named one keeps its hostname.
 */
async function restorePrevious(ctx: CliContext, mode: TunnelMode, port: number): Promise<string> {
  const current = readService(ctx, 'cloudflared');
  if (isRunning(ctx, current)) await stopServiceQuiet(ctx, 'cloudflared');
  try {
    await spawnTunnel(ctx, mode, port);
    return mode === 'named'
      ? 'restored the previous named tunnel'
      : 'restarted a quick tunnel in its place (new URL: ocproxy tunnel url)';
  } catch (restoreErr) {
    return `restoring the previous ${mode} tunnel also failed (${(restoreErr as Error).message})`;
  }
}

/**
 * Make sure a tunnel of the right mode serves `port`.
 *
 * - Named configured (and not `forceQuick`): start it if stopped, never
 *   restart a healthy one; `rotate` is meaningless and ignored.
 * - Quick: start one if stopped; `rotate` replaces a running one so
 *   Cloudflare issues a new hostname.
 * - A running tunnel of the other mode, or one serving another port, is
 *   replaced only after the new mode's arguments validate, and comes back
 *   if the replacement fails to start.
 */
export async function ensureTunnel(
  ctx: CliContext,
  options: {
    port?: number;
    rotate?: boolean;
    forceQuick?: boolean;
    waitPublished?: boolean;
    quickRetryMs?: number[];
  } = {},
): Promise<TunnelStart> {
  const port = options.port ?? proxyPortOf(ctx);
  const cfg = tunnelConfig(ctx);
  const mode: TunnelMode = options.forceQuick || !cfg.tunnel ? 'quick' : 'named';
  const typical = typicalTunnelMs(ctx);
  const started = Date.now();
  const existing = readService(ctx, 'cloudflared');
  const running = isRunning(ctx, existing);
  const runningMode: TunnelMode | null = running ? (existing.mode ?? (cfg.tunnel ? 'named' : 'quick')) : null;
  const sameMode = runningMode === mode;
  const target = running && runningMode ? targetPortOf(ctx, existing, runningMode) : null;
  const samePort = running && (target === null || target === port);
  const rotate = mode === 'quick' && Boolean(options.rotate);

  if (running && sameMode && samePort && !rotate) {
    const url = mode === 'named' ? (cfg.hostname ?? null) : quickTunnelUrl(ctx);
    return {
      mode,
      url,
      pid: existing.pid,
      port,
      started: false,
      rotated: false,
      connected: connectionCount(ctx) > 0,
      elapsed_ms: 0,
      typical_ms: typical,
    };
  }

  // Validate before stopping anything: a bad named config must not take
  // down a working tunnel.
  await tunnelCommandArgs(ctx, mode, port);
  if (running) await stopServiceQuiet(ctx, 'cloudflared');
  progress(
    ctx,
    mode === 'quick'
      ? `starting quick tunnel on 127.0.0.1:${port}; this usually takes about ${Math.max(1, Math.round(typical / 1000))} seconds`
      : `starting named tunnel ${cfg.tunnel} on 127.0.0.1:${port}`,
  );
  let record: ServiceRecord;
  let url: string | null;
  let connected: boolean;
  const retries = [...(options.quickRetryMs ?? QUICK_RETRY_MS)];
  try {
    record = await spawnTunnel(ctx, mode, port);
    if (mode === 'quick') {
      for (;;) {
        try {
          url = await waitQuickUrl(ctx, started);
          break;
        } catch (err) {
          if (!(err instanceof QuickRateLimited)) throw err;
          await stopServiceQuiet(ctx, 'cloudflared');
          const wait = retries.shift();
          if (wait === undefined) throw err;
          progress(ctx, `Cloudflare rate-limited quick tunnels; retrying in ${Math.round(wait / 1000)}s`, 'warn');
          await sleep(wait);
          record = await spawnTunnel(ctx, mode, port);
        }
      }
      if (!url)
        throw new ControlError('cloudflared started but no quick-tunnel URL appeared yet; try ocproxy tunnel url');
      if (options.waitPublished) await waitPublished(ctx, url, started);
    } else {
      url = cfg.hostname ?? null;
    }
    connected = await waitConnected(ctx, record.pid);
    if (!ctx.runtime.process.isAlive(record.pid)) {
      clearService(ctx, 'cloudflared');
      const tail = readLog(ctx).trim().split('\n').slice(-3).join(' | ');
      throw new ControlError(`cloudflared exited${tail ? `: ${tail}` : ''}`);
    }
  } catch (err) {
    if (!running || !runningMode) throw err;
    throw new ControlError(
      `${(err as Error).message}; ${await restorePrevious(ctx, runningMode, target ?? existing.port)}`,
    );
  }
  const elapsed = Date.now() - started;
  if (mode === 'quick') rememberTunnelMs(ctx, elapsed);
  progress(ctx, `tunnel ready in ${Math.max(1, Math.round(elapsed / 1000))} seconds`);
  return {
    mode,
    url,
    pid: record.pid,
    port,
    started: true,
    rotated: running && rotate,
    connected,
    elapsed_ms: elapsed,
    typical_ms: typical,
  };
}

export interface TunnelCheck {
  name: string;
  ok: boolean;
  detail: string;
}

/**
 * Doctor checklist. Named: login, credentials, process in named mode,
 * connectors, public DNS, `/health` through the hostname. Quick: process and
 * `/health` when running. Nothing here starts or stops a tunnel.
 */
export async function tunnelChecks(ctx: CliContext): Promise<TunnelCheck[]> {
  const cfg = tunnelConfig(ctx);
  const state = tunnelState(ctx);
  const checks: TunnelCheck[] = [];
  if (cfg.tunnel) {
    const loggedIn = ctx.runtime.fs.statKind(certPath(ctx)) === 'file';
    checks.push({
      name: 'tunnel:login',
      ok: loggedIn,
      detail: loggedIn ? certPath(ctx) : 'no cert.pem; run ocproxy tunnel login',
    });
    const credentials = cfg.id
      ? ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', `${cfg.id}.json`)
      : null;
    const hasCredentials = credentials !== null && ctx.runtime.fs.statKind(credentials) === 'file';
    checks.push({
      name: 'tunnel:credentials',
      ok: hasCredentials,
      detail: hasCredentials
        ? `${cfg.tunnel} (${cfg.id})`
        : cfg.id
          ? `missing ${credentials}; run ocproxy tunnel login`
          : `tunnel id unknown; run ocproxy tunnel use ${cfg.tunnel}`,
    });
    const host = hostnameOf(cfg.hostname);
    if (!host) {
      checks.push({
        name: 'tunnel:dns',
        ok: false,
        detail: `no hostname; run ocproxy tunnel use ${cfg.tunnel} --hostname URL`,
      });
    } else {
      const published = await hostnamePublished(host);
      checks.push({
        name: 'tunnel:dns',
        ok: published,
        detail: published ? `${host} resolves publicly` : `${host} does not resolve; run ocproxy tunnel route`,
      });
    }
  }
  const wrongMode = state.running && state.mode !== state.configured_mode;
  checks.push({
    name: 'tunnel:process',
    ok: cfg.tunnel ? state.running && !wrongMode : !wrongMode,
    detail: !state.running
      ? cfg.tunnel
        ? 'stopped; ocproxy tunnel start runs the named tunnel'
        : 'stopped (quick tunnels start on demand)'
      : wrongMode
        ? `running ${state.mode}, configured ${state.configured_mode}; ocproxy tunnel start switches`
        : `running ${state.mode} pid ${state.pid}`,
  });
  if (!state.running) return checks;
  checks.push({
    name: 'tunnel:connectors',
    ok: state.connections > 0,
    detail:
      state.connections > 0
        ? `${state.connections} registered`
        : 'none registered; see ocproxy service logs cloudflared',
  });
  if (state.url) {
    let answered = false;
    try {
      const res = await ctx.runtime.network.fetch(`${state.url}/health`, { signal: AbortSignal.timeout(5000) });
      answered = res.ok;
    } catch {
      answered = false;
    }
    checks.push({
      name: 'tunnel:health',
      ok: answered,
      detail: answered ? `${state.url}/health answers` : `${state.url}/health did not answer`,
    });
  }
  return checks;
}

export async function stopTunnel(ctx: CliContext): Promise<boolean> {
  return stopServiceQuiet(ctx, 'cloudflared');
}

export interface NamedTunnel {
  id: string | null;
  name: string | null;
  created: string | null;
}

/** `cloudflared tunnel list`, parsed for the CLI table and the dashboard. */
export async function listNamedTunnels(ctx: CliContext): Promise<NamedTunnel[]> {
  const listed = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
  if (listed.exitCode !== 0) {
    throw new ControlError(listed.stderr.trim() || 'could not list tunnels');
  }
  return listed.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(1)
    .map((line) => {
      const parts = line.split(/\s+/);
      return {
        id: parts[0] ?? null,
        name: parts[1] ?? null,
        created: parts.slice(2).join(' ') || null,
      };
    });
}

export async function createNamedTunnel(
  ctx: CliContext,
  name: string,
): Promise<{ name: string; id: string | null; detail: string }> {
  if (!name) throw new ControlError('name is required');
  const created = await ctx.runtime.process.run('cloudflared', ['tunnel', 'create', name], { timeoutMs: 20_000 });
  if (created.exitCode !== 0) throw new ControlError(created.stderr.trim() || 'create failed');
  const detail = created.stdout.trim();
  return { name, id: detail.match(/[0-9a-f-]{36}/i)?.[0] ?? null, detail };
}

export async function installCloudflared(
  ctx: CliContext,
): Promise<{ installed: boolean; version: string | null; hint: string }> {
  const version = await cloudflaredVersion(ctx.runtime.process);
  const hint =
    'install cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ (or your package manager)';
  if (version) return { installed: true, version, hint };
  throw new ControlError(hint);
}
