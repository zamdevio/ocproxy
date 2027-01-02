import { createConfigStore, loadConfig } from '@ocproxy/core';
import { tailscaleIp } from '@ocproxy/core';
import { controlOrFail } from '../control';
import { ensureTailscaleServe, tailscaleServeTargetPort, tailscaleServeUrl } from '../control/tailscale';
import { refreshTailnetBind, widenHost } from '../control/widen';
import { fail, print } from '../output';
import { renderQrTerminal } from '../qrterm';
import { localControlHeaders } from '../service/local-control';
import { type BindReason, isRunning, liveTunnelUrl, readService, startService, stopService } from '../service/services';
import { ensureWebAssets, pairAssetsCommand } from '../service/web-assets';
import { report } from '../style';
import { hostAllowsDirectTailnet } from '../tailnet';
import { type TunnelMode, type TunnelStart, ensureTunnel, tunnelState } from '../tunnel/control';
import type { CliContext } from '../types';
import { uiCommand } from './ui';

function flagOn(ctx: CliContext, name: string): boolean {
  return ctx.flags[name] === true || ctx.flags[name] === 'true';
}

/** Explicit `--port`, then the running service, then config. */
export function pairPreferredPort(
  flagPort: string | boolean | undefined,
  runningPort: number | undefined,
  configPort: number,
): number {
  if (typeof flagPort === 'string' && flagPort.trim()) {
    const parsed = Number(flagPort);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  if (typeof runningPort === 'number' && runningPort > 0) return runningPort;
  return configPort;
}

/**
 * Bring up the tunnel pairing should use. A configured named tunnel is kept
 * (started if stopped, never replaced); quick tunnels rotate on `--tunnel`
 * so the printed link is fresh. `--quick` forces a quick tunnel.
 */
async function pairTunnel(ctx: CliContext, port: number, rotate: boolean): Promise<TunnelStart> {
  const forceQuick = flagOn(ctx, 'quick');
  return controlOrFail(ctx, () => ensureTunnel(ctx, { port, rotate, forceQuick, waitPublished: rotate }));
}

function modeNote(mode: TunnelMode | null): string {
  if (mode === 'named') return 'named, stable';
  if (mode === 'quick') return 'quick, changes on restart';
  return '';
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Human-readable local expiry: `Dec 15, 2026, 4:02 PM (12mins)`. */
function formatExpiresLocal(iso: string, nowMs = Date.now()): string {
  const at = new Date(iso);
  const mins = Math.max(0, Math.round((at.getTime() - nowMs) / 60_000));
  const local = at.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${local} (${mins}mins)`;
}

/**
 * QR for phones: serve → tailscale → cloudflared. Never a loopback-only URL.
 */
function remoteQrUrl(opts: {
  serve?: string | null;
  tailscale?: string | null;
  tunnel?: string | null;
}): string | null {
  return opts.serve || opts.tailscale || opts.tunnel || null;
}

/**
 * Mint a fresh pairing link on the running service over its loopback control
 * route. The nonce lives only in the service's memory; no handoff file, and
 * the service keeps running so existing sessions survive.
 */
async function mintPairingLink(ctx: CliContext, port: number): Promise<{ nonce: string; expires_at: string }> {
  const url = `http://127.0.0.1:${port}/api/pair/mint`;
  let lastError = '';
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const res = await ctx.runtime.network.fetch(url, {
        method: 'POST',
        headers: localControlHeaders(ctx),
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) {
        return (await res.json()) as { nonce: string; expires_at: string };
      }
      lastError = `HTTP ${res.status}`;
    } catch (e) {
      lastError = String((e as Error).message);
    }
    await sleep(250);
  }
  throw new Error(`the service did not accept a pairing mint on 127.0.0.1:${port} (${lastError})`);
}

/**
 * `pair url`: print the current reachability URLs of a running server
 * without minting anything. Fresh single-use links come from `pair rotate`.
 */
async function pairUrlCommand(ctx: CliContext): Promise<void> {
  const record = readService(ctx, 'proxy');
  if (!isRunning(ctx, record)) fail('server is not running: run `ocproxy service start`', ctx.opts);

  const port = record?.port ?? 7410;
  let tunnelWaitMs = 0;
  if (flagOn(ctx, 'tunnel')) tunnelWaitMs = (await pairTunnel(ctx, port, true)).elapsed_ms;
  let serveWaitMs = 0;
  if (ctx.flags.serve === true || ctx.flags.serve === 'true') {
    const served = await ensureTailscaleServe(ctx, port);
    serveWaitMs = served.elapsed_ms;
    if (!served.url) fail(served.detail ?? 'tailscale serve is not ready', ctx.opts);
  }
  const tailnetIp = await tailscaleIp(ctx.runtime.process);
  const directTailnet = hostAllowsDirectTailnet(record?.host, tailnetIp) ? `http://${tailnetIp}:${port}` : null;
  const tunnelUrl = liveTunnelUrl(ctx);
  const tunnelMode = tunnelState(ctx).mode;
  let serveUrl = await tailscaleServeUrl(ctx.runtime.process);
  let servePort = serveUrl ? await tailscaleServeTargetPort(ctx.runtime.process) : null;
  if (serveUrl && servePort && servePort !== port && !(ctx.flags.serve === true || ctx.flags.serve === 'true')) {
    const refreshed = await ensureTailscaleServe(ctx, port);
    serveWaitMs = refreshed.elapsed_ms;
    serveUrl = refreshed.url ?? (await tailscaleServeUrl(ctx.runtime.process));
    servePort = serveUrl ? await tailscaleServeTargetPort(ctx.runtime.process) : null;
  }
  const serveStale = Boolean(serveUrl && servePort && servePort !== port);
  if (ctx.opts.json) {
    print(
      {
        local: `http://127.0.0.1:${port}`,
        tailnet: directTailnet,
        serve: serveUrl,
        serve_port: servePort,
        serve_stale: serveStale,
        tunnel: tunnelUrl,
        tunnel_mode: tunnelMode,
        port,
        tunnel_wait_ms: tunnelWaitMs,
        serve_wait_ms: serveWaitMs,
      },
      ctx.opts,
    );
    return;
  }
  print(
    report('pair url', [
      ['local', `http://127.0.0.1:${port}`],
      ['tailnet', directTailnet ?? '-'],
      ['serve', serveUrl ?? '-'],
      ...(serveStale
        ? ([['serve note', `points at port ${servePort}; refresh with ocproxy pair url --serve`]] as Array<
            [string, string]
          >)
        : []),
      ['tunnel', tunnelUrl ? `${tunnelUrl}  (${modeNote(tunnelMode)})` : '-'],
      ['port', String(port)],
      ['next', 'ocproxy pair rotate'],
    ]),
    ctx.opts,
  );
  // QR: serve → tailscale → cloudflared; never loopback-only.
  const remoteLink = remoteQrUrl({
    serve: serveUrl,
    tailscale: directTailnet,
    tunnel: tunnelUrl,
  });
  if (remoteLink && !ctx.opts.quiet) {
    print('');
    print(renderQrTerminal(remoteLink));
    print('');
  }
  print('a fresh single-use pairing link: ocproxy pair rotate', ctx.opts);
}

/**
 * `pair start|rotate`: make sure the unified service is running, then mint a
 * fresh single-use pairing nonce over its loopback control route and print
 * the links (local, tailnet, tunnel) plus a terminal QR for the remote one.
 * Pair restarts the service only when the bind address or port changes.
 * That restart keeps the running port unless `--port` is set.
 */
export async function pairCommand(ctx: CliContext, args: string[] = []): Promise<void> {
  const sub = args[0] ?? 'start';
  if (sub === 'assets') return pairAssetsCommand(ctx);
  if (sub === 'url') return pairUrlCommand(ctx);
  if (sub !== 'start' && sub !== 'rotate' && sub !== 'restart') {
    await uiCommand(ctx, args);
    return;
  }
  const wantTunnel = ctx.flags.tunnel === true || ctx.flags.tunnel === 'true';
  const wantServe = ctx.flags.serve === true || ctx.flags.serve === 'true';
  const raw =
    typeof ctx.flags.remote === 'string'
      ? ctx.flags.remote
      : wantTunnel
        ? 'cloudflared'
        : wantServe
          ? 'tailscale'
          : 'auto';
  if (!['auto', 'tailscale', 'cloudflared', 'local'].includes(raw)) {
    fail('--remote must be auto, tailscale, cloudflared, or local', ctx.opts);
  }

  await ensureWebAssets(ctx);
  const tailnetIp = await tailscaleIp(ctx.runtime.process);
  const remote = raw === 'auto' ? (tailnetIp ? 'tailscale' : 'cloudflared') : raw;
  if (remote === 'tailscale' && !tailnetIp) fail('tailscale is not available', ctx.opts);

  const priorSilent = ctx.opts.silent;
  const silentCall = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (!ctx.opts.json) return fn();
    ctx.opts.silent = true;
    try {
      return await fn();
    } finally {
      ctx.opts.silent = priorSilent;
    }
  };

  // If the saved bind is a tailnet IP from before a re-auth, refresh it first
  // (restarting the running proxy when needed) so the service binds the
  // current address instead of failing on the old one.
  await silentCall(() => refreshTailnetBind(ctx, { restart: true }));
  let cfg = loadConfig(ctx.configFile, ctx.runtime);

  // `--widen` opts into the direct tailnet-IP link; it binds the current
  // tailnet address only and keeps loopback as a companion listener. Off by
  // default; declined silently when non-interactive unless --yes is passed.
  if (flagOn(ctx, 'widen')) {
    const outcome = await widenHost(ctx, {
      assumeYes: flagOn(ctx, 'yes'),
      assumeNo: flagOn(ctx, 'no'),
      restart: false,
      reason: 'Pairing with --widen: the direct tailnet-IP link binds that address only; loopback stays reachable.',
    });
    if (outcome.declined === 'tailscale-unavailable') {
      fail('tailscale is not available or has no IPv4 address', ctx.opts);
    }
    if (outcome.changed) cfg = loadConfig(ctx.configFile, ctx.runtime);
  }

  // The service is the long-lived thing: start it once, reuse it after that.
  // A restart only happens when the bind address or port must change — that
  // invalidates links, like any restart.
  const existing = readService(ctx, 'proxy');
  const running = isRunning(ctx, existing) ? existing : null;
  const configHost = cfg.host ?? '127.0.0.1';
  // Bind follows config/explicit flag only. Tailscale reachability comes from
  // serve (targets loopback) or an explicit tailnet-IP bind.
  const desiredHost = String(ctx.flags.host ?? configHost);
  const bindReason: BindReason | undefined = desiredHost === configHost ? undefined : 'flag';
  const preferredPort = pairPreferredPort(ctx.flags.port, running?.port, Number(cfg.port ?? 7410));
  const start = () =>
    startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort,
      host: desiredHost,
      bindReason,
      configFile: ctx.configFile,
      exactPort: true,
    });
  if (!running) {
    await silentCall(() => start());
  } else if (running.host !== desiredHost || (typeof ctx.flags.port === 'string' && running.port !== preferredPort)) {
    // The configured/explicit bind or port changed: honor it.
    await silentCall(async () => {
      await stopService(ctx, 'proxy');
      await start();
    });
  }
  const port = readService(ctx, 'proxy')?.port ?? preferredPort;
  let tunnelWaitMs = 0;
  let serveWaitMs = 0;
  let tunnelStart: TunnelStart | null = null;
  if (wantTunnel || remote === 'cloudflared') {
    tunnelStart = await pairTunnel(ctx, port, wantTunnel);
    tunnelWaitMs = tunnelStart.elapsed_ms;
  }
  // `--remote tailscale` (and `--serve`) must actually publish HTTPS; keep an
  // existing handler that already points at this port.
  const serveWanted = wantServe || remote === 'tailscale';
  if (serveWanted) {
    const currentServe = await tailscaleServeUrl(ctx.runtime.process);
    const currentServePort = currentServe ? await tailscaleServeTargetPort(ctx.runtime.process) : null;
    if (wantServe || !currentServe || currentServePort !== port) {
      const served = await ensureTailscaleServe(ctx, port);
      serveWaitMs = served.elapsed_ms;
      if (!served.url) fail(served.detail ?? 'tailscale serve is not ready', ctx.opts);
    }
  }

  let minted: { nonce: string; expires_at: string };
  try {
    minted = await mintPairingLink(ctx, port);
  } catch (e) {
    fail(String((e as Error).message), ctx.opts);
    return;
  }
  const pair = encodeURIComponent(minted.nonce);

  if (!flagOn(ctx, 'no-onboarding')) {
    try {
      createConfigStore(ctx.configFile, ctx.runtime).update((draft) => {
        // Show the first-run setup once. Never overwrite a completed setup
        // (true) on later pair/rotate calls; Settings -> Rerun setup sets false.
        if (draft.ui?.onboarded !== true) draft.ui = { ...(draft.ui ?? {}), onboarded: false };
      });
    } catch {
      /* onboarding flag is best effort */
    }
  }

  const local = `http://127.0.0.1:${port}/?pair=${pair}`;
  const tailnetExposed = cfg.ui?.expose !== false && cfg.ui?.expose_tailscale !== false;
  const tunnelExposed = cfg.ui?.expose !== false && cfg.ui?.expose_cloudflared !== false;
  const boundHost = readService(ctx, 'proxy')?.host ?? desiredHost;
  const tailnet =
    remote === 'tailscale' && tailnetIp && tailnetExposed && hostAllowsDirectTailnet(boundHost, tailnetIp)
      ? `http://${tailnetIp}:${port}/?pair=${pair}`
      : null;
  // The HTTPS serve domain works for every browser session on the tailnet, so
  // a pair link must exist for it too — otherwise `pair rotate` is useless on
  // the surface people actually bookmark.
  let serveUrl = await tailscaleServeUrl(ctx.runtime.process);
  let servePort = serveUrl ? await tailscaleServeTargetPort(ctx.runtime.process) : null;
  if (serveUrl && servePort && servePort !== port && !wantServe) {
    const refreshed = await ensureTailscaleServe(ctx, port);
    serveWaitMs = refreshed.elapsed_ms;
    serveUrl = refreshed.url ?? (await tailscaleServeUrl(ctx.runtime.process));
    servePort = serveUrl ? await tailscaleServeTargetPort(ctx.runtime.process) : null;
  }
  const serveStale = Boolean(serveUrl && servePort && servePort !== port);
  const tailnetServe = tailnetExposed && serveUrl ? `${serveUrl}/?pair=${pair}` : null;

  const tunnelBase = tunnelStart?.url ?? liveTunnelUrl(ctx);
  const tunnelMode = tunnelStart?.mode ?? tunnelState(ctx).mode;
  const tunnel = tunnelExposed && tunnelBase ? `${tunnelBase}/?pair=${pair}` : null;

  if (ctx.opts.json) {
    print(
      {
        local,
        tailnet,
        tailnet_serve: tailnetServe,
        serve: serveUrl,
        serve_port: servePort,
        serve_stale: serveStale,
        tunnel,
        tunnel_mode: tunnel ? tunnelMode : null,
        expires_at: minted.expires_at,
        port,
        tunnel_wait_ms: tunnelWaitMs,
        serve_wait_ms: serveWaitMs,
      },
      ctx.opts,
    );
    return;
  }

  const expiresHuman = formatExpiresLocal(minted.expires_at);
  print('');
  print(`open a link to pair. links work once and expire at ${expiresHuman}.`);
  print('');
  print(
    report(sub === 'rotate' ? 'pair rotate' : sub === 'restart' ? 'pair restart' : 'pair start', [
      ['remote', remote],
      ['port', String(port)],
      ['local', local],
      ['tailnet', tailnet ?? (tailnetExposed ? '-' : 'blocked')],
      ['serve', tailnetServe ?? (tailnetExposed ? '-' : 'blocked')],
      ...(serveStale
        ? ([['serve note', `points at port ${servePort}; refresh with ocproxy pair rotate --serve`]] as Array<
            [string, string]
          >)
        : []),
      ['tunnel', tunnel ? `${tunnel}  (${modeNote(tunnelMode)})` : tunnelExposed ? '-' : 'blocked'],
      ...(tunnelWaitMs
        ? ([['tunnel ready', `${Math.max(1, Math.round(tunnelWaitMs / 1000))}s`]] as Array<[string, string]>)
        : []),
      ...(serveWaitMs
        ? ([['serve ready', `${Math.max(1, Math.round(serveWaitMs / 1000))}s`]] as Array<[string, string]>)
        : []),
      ['expires', expiresHuman],
    ]),
  );

  // QR matches the selected remote surface. Never loopback; skip when --remote local.
  const remoteLink =
    remote === 'local'
      ? null
      : remote === 'tailscale'
        ? (tailnetServe ?? tailnet)
        : remote === 'cloudflared'
          ? tunnel
          : remoteQrUrl({
              serve: tailnetServe,
              tailscale: tailnet,
              tunnel,
            });
  if (remoteLink) {
    print('');
    print(renderQrTerminal(remoteLink));
  }
  print('');
  print('scan the qr to pair from a phone; the nonce is single-use and never stored');
  print('over SSH? forward the port, then open the link on your machine:');
  print(`ssh -L ${port}:127.0.0.1:${port} <host>`);
}
