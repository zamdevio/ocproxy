import { formatCliFailure, loadConfig, tailscaleStatus } from '@ocproxy/core';
import { ControlError } from '.';
import { type BindReason, isRunning, progress, readService, rebindSuggested } from '../service/services';
import { isTailnetAddress, isWildcardHost } from '../tailnet';
import type { CliContext } from '../types';
import { type TailnetRefreshOutcome, refreshTailnetBind } from './widen';

/**
 * Tailscale lifecycle shared by `ocproxy tailscale` and the dashboard API.
 * ocproxy only owns the serve handlers that proxy to its own port; other
 * serve config on the machine is left alone. Nothing here prints or exits:
 * failures surface as `ControlError`.
 */

type Run = CliContext['runtime']['process'];

export interface ServeHandler {
  /** MagicDNS name the handler is published on. */
  host: string;
  listen: number;
  scheme: 'https' | 'http';
  path: string;
  target: string;
  /** Local port of a 127.0.0.1/localhost target, else null. */
  port: number | null;
  url: string;
  /** Published on a name this device no longer has (renamed node). */
  stale: boolean;
}

interface ServeJson {
  TCP?: Record<string, { HTTPS?: boolean; HTTP?: boolean }>;
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>;
}

interface StatusJson {
  BackendState?: string;
  Self?: { HostName?: string; DNSName?: string; TailscaleIPs?: string[] };
  CurrentTailnet?: { MagicDNSName?: string; Name?: string; MagicDNSSuffix?: string };
  Peer?: Record<string, unknown>;
}

export interface ProxyBind {
  running: boolean;
  host: string | null;
  port: number;
  configured_host: string;
  bind_reason: BindReason | null;
  /** Bound somewhere other than config.host for a reason exposure created. */
  rebind_suggested: boolean;
  /** Configured/active bind is a direct tailnet address (or legacy wildcard). */
  direct_tailnet: boolean;
  /** Tailscale assigned a different IP than the configured tailnet bind. */
  tailnet_stale: boolean;
}

export interface TailscaleState {
  installed: boolean;
  state: string | null;
  device: string | null;
  dns: string | null;
  ip: string | null;
  ips: string[];
  tailnet: string | null;
  peers: number;
  /** ocproxy's serve handlers on this device's current name. */
  serve: ServeHandler[];
  /** ocproxy handlers left on names this device no longer has. */
  stale_serve: ServeHandler[];
  serve_url: string | null;
  serve_port: number | null;
  serve_matches_port: boolean | null;
  proxy: ProxyBind;
}

export interface TailscaleOff {
  serve_removed: ServeHandler[];
  serve_remaining: ServeHandler[];
  serve_error: string | null;
  tailnet: 'down' | 'kept' | 'already down';
  /** The tailnet was down; it was connected briefly to remove a dormant handler. */
  reconnected: boolean;
  proxy: ProxyBind;
}

const LOCAL_TARGET = /^https?:\/\/(?:127\.0\.0\.1|localhost):(\d+)/;

async function runTs(run: Run, args: string[], timeoutMs = 8000) {
  try {
    return await run.run('tailscale', args, { timeoutMs });
  } catch (e) {
    return { exitCode: 127, stdout: '', stderr: String((e as Error).message) };
  }
}

export async function tailscaleInstalled(run: Run): Promise<boolean> {
  return (await runTs(run, ['version'], 5000)).exitCode === 0;
}

async function readStatusJson(run: Run): Promise<StatusJson | null> {
  const raw = await tailscaleStatus(run);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StatusJson;
  } catch {
    return null;
  }
}

function dnsName(status: StatusJson | null): string | null {
  return status?.Self?.DNSName?.replace(/\.$/, '') || null;
}

/** Every serve handler, parsed from `tailscale serve status --json`; null when unreadable. */
export async function serveHandlers(run: Run, currentDns: string | null): Promise<ServeHandler[] | null> {
  const result = await runTs(run, ['serve', 'status', '--json'], 5000);
  if (result.exitCode !== 0) return null;
  let parsed: ServeJson;
  try {
    parsed = (result.stdout.trim() ? JSON.parse(result.stdout) : {}) as ServeJson;
  } catch {
    return null;
  }
  const handlers: ServeHandler[] = [];
  for (const [hostPort, web] of Object.entries(parsed.Web ?? {})) {
    const cut = hostPort.lastIndexOf(':');
    const host = cut > 0 ? hostPort.slice(0, cut) : hostPort;
    const listen = Number(cut > 0 ? hostPort.slice(cut + 1) : 443);
    const scheme = parsed.TCP?.[String(listen)]?.HTTP ? 'http' : 'https';
    for (const [path, handler] of Object.entries(web.Handlers ?? {})) {
      const target = handler.Proxy ?? '';
      const match = target.match(LOCAL_TARGET);
      const defaultPort = scheme === 'https' ? 443 : 80;
      handlers.push({
        host,
        listen,
        scheme,
        path,
        target,
        port: match ? Number(match[1]) : null,
        url: `${scheme}://${host}${listen === defaultPort ? '' : `:${listen}`}${path === '/' ? '' : path}`,
        stale: currentDns !== null && host !== currentDns,
      });
    }
  }
  return handlers;
}

/** Ports that count as ocproxy's: the running proxy and the configured one. */
export function proxyPorts(ctx: CliContext): number[] {
  const record = readService(ctx, 'proxy');
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  const ports = new Set<number>([cfg.port ?? 7410]);
  if (isRunning(ctx, record)) ports.add(record.port);
  return [...ports];
}

export function proxyBind(ctx: CliContext): ProxyBind {
  const record = readService(ctx, 'proxy');
  const running = isRunning(ctx, record);
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  const configuredHost = cfg.host ?? '127.0.0.1';
  return {
    running,
    host: running ? (record?.host ?? null) : null,
    port: running && record ? record.port : (cfg.port ?? 7410),
    configured_host: configuredHost,
    bind_reason: running ? (record?.bindReason ?? null) : null,
    rebind_suggested: rebindSuggested(record, configuredHost, running),
    direct_tailnet:
      isTailnetAddress(configuredHost) ||
      isWildcardHost(configuredHost) ||
      (running && record ? isTailnetAddress(record.host) || isWildcardHost(record.host) : false),
    tailnet_stale: false,
  };
}

export async function tailscaleState(ctx: CliContext): Promise<TailscaleState> {
  const run = ctx.runtime.process;
  const status = await readStatusJson(run);
  const installed = status !== null || (await tailscaleInstalled(run));
  const dns = dnsName(status);
  const ports = proxyPorts(ctx);
  const ours = ((installed ? await serveHandlers(run, dns) : null) ?? []).filter(
    (h) => h.port !== null && ports.includes(h.port),
  );
  const live = ours.filter((h) => !h.stale);
  const proxy = proxyBind(ctx);
  const servePort = live[0]?.port ?? null;
  const ips = status?.Self?.TailscaleIPs ?? [];
  const ip = ips.find((item) => item.includes('.')) ?? ips[0] ?? null;
  if (isTailnetAddress(proxy.configured_host) && ip !== null && ip !== proxy.configured_host) {
    proxy.tailnet_stale = true;
    proxy.rebind_suggested = true;
  }
  return {
    installed,
    state: status?.BackendState ?? null,
    device: status?.Self?.HostName ?? null,
    dns,
    ip,
    ips,
    tailnet: status?.CurrentTailnet?.MagicDNSName ?? status?.CurrentTailnet?.Name ?? null,
    peers: Object.keys(status?.Peer ?? {}).length,
    serve: live,
    stale_serve: ours.filter((h) => h.stale),
    serve_url: live[0]?.url ?? null,
    serve_port: servePort,
    serve_matches_port: servePort === null || !proxy.running ? null : servePort === proxy.port,
    proxy,
  };
}

function failureText(result: { exitCode: number; stdout: string; stderr: string }, fallback: string): string {
  return formatCliFailure('tailscale', result) ?? (result.stderr.trim() || result.stdout.trim() || fallback);
}

/**
 * Remove ocproxy's serve handlers on this device (any listener or path that
 * proxies to ocproxy's port). Other handlers stay.
 */
export async function removeOcproxyServe(
  ctx: CliContext,
): Promise<{ removed: ServeHandler[]; remaining: ServeHandler[]; error: string | null }> {
  const run = ctx.runtime.process;
  const dns = dnsName(await readStatusJson(run));
  const ports = proxyPorts(ctx);
  const ours = (h: ServeHandler) => h.port !== null && ports.includes(h.port);
  const all = (await serveHandlers(run, dns)) ?? [];
  const before = all.filter(ours);
  let error: string | null = null;
  if (before.length > 0 && before.length === all.length) {
    // Everything configured is ocproxy's, so a reset is exactly scoped and
    // also clears handlers left under an old device name.
    const result = await runTs(run, ['serve', 'reset']);
    if (result.exitCode !== 0) error = failureText(result, 'tailscale serve reset failed');
  } else {
    const done = new Set<string>();
    for (const handler of before.filter((h) => !h.stale)) {
      const key = `${handler.scheme}:${handler.listen}:${handler.path}`;
      if (done.has(key)) continue;
      done.add(key);
      const args = ['serve', `--${handler.scheme}=${handler.listen}`];
      if (handler.path !== '/') args.push(`--set-path=${handler.path}`);
      args.push('off');
      const result = await runTs(run, args);
      if (result.exitCode !== 0) error = failureText(result, `tailscale ${args.join(' ')} failed`);
    }
  }
  const after = ((await serveHandlers(run, dns)) ?? []).filter(ours);
  const left = new Set(after.map((h) => `${h.host}|${h.listen}|${h.path}`));
  return {
    removed: before.filter((h) => !left.has(`${h.host}|${h.listen}|${h.path}`)),
    remaining: after,
    error,
  };
}

/**
 * Stop ocproxy's tailscale exposure, then (unless kept) the tailnet. Serve is
 * removed first so the next `tailscale up` cannot re-publish it. Rebinding the
 * proxy is left to the caller (CLI restarts inline; the API defers it).
 */
export async function tailscaleOff(ctx: CliContext, options: { keepTailnet?: boolean } = {}): Promise<TailscaleOff> {
  const run = ctx.runtime.process;
  if (!(await tailscaleInstalled(run))) throw new ControlError('tailscale is not installed');
  const status = await readStatusJson(run);
  const wasDown = status?.BackendState === 'Stopped';
  // tailscale refuses serve edits while stopped, yet `up` restores the
  // config; reconnect briefly so a dormant handler cannot come back later.
  let reconnected = false;
  if (wasDown) {
    const ports = proxyPorts(ctx);
    const dormant = ((await serveHandlers(run, dnsName(status))) ?? []).some(
      (h) => h.port !== null && ports.includes(h.port),
    );
    if (dormant) reconnected = (await runTs(run, ['up'], 20_000)).exitCode === 0;
  }
  const serve = await removeOcproxyServe(ctx);
  if (wasDown && serve.remaining.length > 0 && !reconnected && !serve.error) {
    serve.error = 'tailnet is down and could not reconnect to remove serve; run ocproxy tailscale on, then off';
  }
  let tailnet: TailscaleOff['tailnet'] = 'kept';
  if (wasDown && !reconnected) tailnet = 'already down';
  else if (!options.keepTailnet || reconnected) {
    const down = await runTs(run, ['down'], 15_000);
    if (down.exitCode !== 0) throw new ControlError(failureText(down, 'tailscale down failed'));
    tailnet = wasDown ? 'already down' : 'down';
  }
  return {
    serve_removed: serve.removed,
    serve_remaining: serve.remaining,
    serve_error: serve.error,
    tailnet,
    reconnected,
    proxy: proxyBind(ctx),
  };
}

/** `tailscale up` only: turning the tailnet on never re-publishes serve. */
export async function tailscaleOn(
  ctx: CliContext,
  options: { restart?: boolean } = {},
): Promise<{ login_url: string | null; state: TailscaleState; refresh: TailnetRefreshOutcome }> {
  const run = ctx.runtime.process;
  if (!(await tailscaleInstalled(run))) throw new ControlError('tailscale is not installed');
  const up = await runTs(run, ['up'], 20_000);
  const loginUrl = `${up.stdout}\n${up.stderr}`.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0] ?? null;
  if (up.exitCode !== 0 && !loginUrl) throw new ControlError(failureText(up, 'tailscale up failed'));
  // The API must not kill the process serving its own request; it schedules
  // a detached restart instead. The CLI can restart inline safely.
  const refresh = await refreshTailnetBind(ctx, { restart: options.restart === true });
  return { login_url: loginUrl, state: await tailscaleState(ctx), refresh };
}

/**
 * HTTPS URL tailscale serve exposes for the proxy (if one is configured), so
 * every pairing surface (local, direct tailnet, serve domain) can carry the
 * same single-use `?pair=` nonce.
 */
export async function ensureTailscaleServe(
  ctx: CliContext,
  port: number,
): Promise<{ url: string | null; elapsed_ms: number; detail: string | null }> {
  const started = Date.now();
  progress(ctx, `starting tailscale serve for 127.0.0.1:${port}; this usually takes a few seconds`);
  const target = `http://127.0.0.1:${port}`;
  const result = await ctx.runtime.process.run('tailscale', ['serve', '--bg', target], { timeoutMs: 12_000 });
  const out = `${result.stdout}\n${result.stderr}`.trim();
  if (/serve is not enabled|login\.tailscale\.com/i.test(out)) {
    return { url: null, elapsed_ms: Date.now() - started, detail: out || 'tailscale serve needs to be enabled' };
  }
  if (result.exitCode !== 0 && result.exitCode !== 124 && result.exitCode !== 143) {
    return {
      url: null,
      elapsed_ms: Date.now() - started,
      detail: out || `tailscale serve exited ${result.exitCode}`,
    };
  }
  let url = await tailscaleServeUrl(ctx.runtime.process);
  for (let i = 0; i < 10 && !url; i++) {
    if (i > 0 && i % 2 === 0) {
      progress(ctx, `still waiting for the serve URL (${Math.round((Date.now() - started) / 1000)}s)`);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    url = await tailscaleServeUrl(ctx.runtime.process);
  }
  const elapsed = Date.now() - started;
  if (url) progress(ctx, `serve ready in ${Math.max(1, Math.round(elapsed / 1000))} seconds`);
  return { url, elapsed_ms: elapsed, detail: url ? null : out || 'serve URL is not ready yet' };
}

export async function tailscaleServeTargetPort(run: CliContext['runtime']['process']): Promise<number | null> {
  try {
    const result = await run.run('tailscale', ['serve', 'status'], { timeoutMs: 5000 });
    if (result.exitCode !== 0) return null;
    const text = `${result.stdout}\n${result.stderr}`;
    const match = text.match(/127\.0\.0\.1:(\d+)/);
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

/** Wipe every tailscale serve handler on this machine. */
export async function resetTailscaleServe(ctx: CliContext): Promise<{ serve: 'cleared'; scope: 'all' }> {
  const result = await ctx.runtime.process.run('tailscale', ['serve', 'reset'], { timeoutMs: 8000 });
  if (result.exitCode !== 0) throw new ControlError(result.stderr.trim() || 'serve reset failed');
  return { serve: 'cleared', scope: 'all' };
}

export async function tailscaleServeUrl(run: CliContext['runtime']['process']): Promise<string | null> {
  try {
    const result = await run.run('tailscale', ['serve', 'status'], { timeoutMs: 5000 });
    if (result.exitCode !== 0) return null;
    const text = `${result.stdout}\n${result.stderr}`;
    const match = text.match(/https:\/\/\S+\.ts\.net/i);
    return match ? (match[0] as string).replace(/[),.;]+$/, '') : null;
  } catch {
    return null;
  }
}
