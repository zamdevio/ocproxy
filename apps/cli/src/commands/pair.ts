import { type PathSet, type RuntimeAdapters, loadConfig } from '@ocproxy/core';
import { tailscaleIp } from '@ocproxy/core';
import { fail, print } from '../output';
import { renderQrTerminal } from '../qrterm';
import { isRunning, liveTunnelUrl, readService, rotateQuickTunnel, startService, stopService } from '../services';
import { report } from '../style';
import type { CliContext } from '../types';
import { tailscaleServeUrl } from './tailscale';
import { uiCommand } from './ui';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Mint a fresh pairing link on the running service over its loopback control
 * route. The nonce lives only in the service's memory; no handoff file, and
 * the service keeps running so existing sessions survive.
 */
async function mintPairingLink(
  runtime: RuntimeAdapters,
  paths: PathSet,
  port: number,
): Promise<{ nonce: string; expires_at: string }> {
  const url = `http://127.0.0.1:${port}/api/pair/mint`;
  let lastError = '';
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const res = await runtime.network.fetch(url, {
        method: 'POST',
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
  if (ctx.flags.tunnel === true || ctx.flags.tunnel === 'true') {
    await rotateQuickTunnel(ctx, port);
  }
  const tailnetIp = await tailscaleIp(ctx.runtime.process);
  const tunnelUrl = liveTunnelUrl(ctx);
  if (ctx.opts.json) {
    print(
      {
        local: `http://127.0.0.1:${port}`,
        tailnet: tailnetIp ? `http://${tailnetIp}:${port}` : null,
        tunnel: tunnelUrl,
        port,
      },
      ctx.opts,
    );
    return;
  }
  print(
    report('pair url', [
      ['local', `http://127.0.0.1:${port}`],
      ['tailnet', tailnetIp ? `http://${tailnetIp}:${port}` : '-'],
      ['tunnel', tunnelUrl ?? '-'],
      ['port', String(port)],
      ['next', 'ocproxy pair rotate'],
    ]),
    ctx.opts,
  );
  // QR only for a remote surface: a loopback URL is useless from a phone.
  const remoteLink = tunnelUrl ?? (tailnetIp ? `http://${tailnetIp}:${port}` : null);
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
 * The service keeps running: pair never restarts it, so existing dashboard
 * sessions survive; a restart (service restart) invalidates every link.
 */
export async function pairCommand(ctx: CliContext, args: string[] = []): Promise<void> {
  const sub = args[0] ?? 'start';
  if (sub === 'url') return pairUrlCommand(ctx);
  if (sub !== 'start' && sub !== 'rotate') {
    await uiCommand(ctx, args);
    return;
  }
  const wantTunnel = ctx.flags.tunnel === true || ctx.flags.tunnel === 'true';
  const raw = typeof ctx.flags.remote === 'string' ? ctx.flags.remote : wantTunnel ? 'cloudflared' : 'auto';
  if (!['auto', 'tailscale', 'cloudflared', 'local'].includes(raw)) {
    fail('--remote must be auto, tailscale, cloudflared, or local', ctx.opts);
  }

  const tailnetIp = await tailscaleIp(ctx.runtime.process);
  const remote = raw === 'auto' ? (tailnetIp ? 'tailscale' : 'cloudflared') : raw;
  if (remote === 'tailscale' && !tailnetIp) fail('tailscale is not available', ctx.opts);
  const cfg = loadConfig(ctx.configFile, ctx.runtime);

  // The service is the long-lived thing: start it once, reuse it after that.
  // A restart only happens when the bind address must change (tailscale needs
  // all interfaces) — that invalidates links, like any restart.
  const existing = readService(ctx, 'proxy');
  const desiredHost =
    remote === 'tailscale' && ctx.flags.host === undefined
      ? '0.0.0.0'
      : String(ctx.flags.host ?? cfg.host ?? '127.0.0.1');
  if (!isRunning(ctx, existing)) {
    await startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort: Number(ctx.flags.port ?? cfg.port ?? 7410),
      host: desiredHost,
      configFile: ctx.configFile,
      exactPort: true,
    });
  } else if (existing && existing.host !== desiredHost && existing.host !== '0.0.0.0' && desiredHost === '0.0.0.0') {
    await stopService(ctx, 'proxy');
    await startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort: Number(ctx.flags.port ?? cfg.port ?? 7410),
      host: desiredHost,
      configFile: ctx.configFile,
      exactPort: true,
    });
  }
  const port = readService(ctx, 'proxy')?.port ?? Number(ctx.flags.port ?? cfg.port ?? 7410);
  if (wantTunnel) await rotateQuickTunnel(ctx, port);

  let minted: { nonce: string; expires_at: string };
  try {
    minted = await mintPairingLink(ctx.runtime, ctx.paths, port);
  } catch (e) {
    fail(String((e as Error).message), ctx.opts);
    return;
  }
  const pair = encodeURIComponent(minted.nonce);

  const local = `http://127.0.0.1:${port}/?pair=${pair}`;
  const tailnet = remote === 'tailscale' && tailnetIp ? `http://${tailnetIp}:${port}/?pair=${pair}` : null;
  // The HTTPS serve domain works for every browser session on the tailnet, so
  // a pair link must exist for it too — otherwise `pair rotate` is useless on
  // the surface people actually bookmark.
  const serveUrl = await tailscaleServeUrl(ctx.runtime.process);
  const tailnetServe = remote === 'tailscale' && serveUrl ? `${serveUrl}/?pair=${pair}` : null;

  let tunnel: string | null = null;
  if (remote === 'cloudflared') {
    const running = readService(ctx, 'cloudflared');
    if (!isRunning(ctx, running)) {
      await startService(ctx, 'cloudflared', {
        entryArgs: [],
        preferredPort: port,
        host: '127.0.0.1',
        command: { exec: 'cloudflared', args: ['tunnel', '--url', `http://127.0.0.1:${port}`] },
      });
    }
    let url = liveTunnelUrl(ctx);
    for (let i = 0; i < 10 && !url; i++) {
      await sleep(500);
      url = liveTunnelUrl(ctx);
    }
    tunnel = url ? `${url}/?pair=${pair}` : null;
  }

  if (ctx.opts.json) {
    print({ local, tailnet, tailnet_serve: tailnetServe, tunnel, expires_at: minted.expires_at, port }, ctx.opts);
    return;
  }

  print('');
  print(`open a link to pair. links work once and expire at ${minted.expires_at}.`);
  print('');
  print(
    report(sub === 'rotate' ? 'pair rotate' : 'pair start', [
      ['remote', remote],
      ['port', String(port)],
      ['local', local],
      ['tailnet', tailnet ?? '-'],
      ['serve', tailnetServe ?? '-'],
      ['tunnel', tunnel ?? (remote === 'cloudflared' ? 'starting; run ocproxy tunnel url' : '-')],
      ['expires', minted.expires_at],
    ]),
  );

  // Only a remote surface is scannable from a phone: a QR of a loopback URL
  // points another device at itself. Remote mode prints the QR of the best
  // remote link; `--remote local` or plain `pair` skips it.
  const remoteLink = tunnel ?? tailnetServe ?? tailnet;
  if (remoteLink && remote !== 'local') {
    print('');
    print(renderQrTerminal(remoteLink));
  }
  print('');
  print('scan the qr to pair from a phone; the nonce is single-use and never stored');
  print('over SSH? forward the port, then open the link on your machine:');
  print(`ssh -L ${port}:127.0.0.1:${port} <host>`);
}
