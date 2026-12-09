import { PAIRING_TTL_MS, loadConfig, mintPairingSecret, writePairingRecord } from '@ocproxy/core';
import { tailscaleIp } from '@ocproxy/expose';
import { fail, print } from '../output';
import { renderQrTerminal } from '../qrterm';
import { isRunning, logFile, readService, startService, stopService } from '../services';
import type { CliContext } from '../types';
import { uiCommand } from './ui';

function quickUrl(ctx: CliContext): string | null {
  try {
    const text = ctx.runtime.fs.readText(logFile(ctx, 'cloudflared'));
    const matches = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/gi);
    return matches ? (matches[matches.length - 1] as string) : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * `pair url`: print the current reachability URLs of a running server
 * without minting anything. Fresh single-use links come from `pair rotate`.
 */
async function pairUrlCommand(ctx: CliContext): Promise<void> {
  const record = readService(ctx, 'proxy');
  if (!isRunning(ctx, record)) fail('server is not running: run `ocproxy pair` or `ocproxy start`', ctx.opts);

  const port = record.port;
  const tailnetIp = await tailscaleIp(ctx.runtime.process);
  const tunnelUrl = quickUrl(ctx);
  const lines = [`local   http://127.0.0.1:${port}`];
  if (tailnetIp) lines.push(`tailnet http://${tailnetIp}:${port}`);
  if (tunnelUrl) lines.push(`tunnel  ${tunnelUrl}`);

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
  for (const line of lines) print(line);
  // QR only for a remote surface: a loopback URL is useless from a phone.
  const remoteLink = tunnelUrl ?? (tailnetIp ? `http://${tailnetIp}:${port}` : null);
  if (remoteLink && !ctx.opts.quiet) {
    print('');
    print(renderQrTerminal(remoteLink));
    print('');
  }
  print('a fresh single-use pairing link: ocproxy pair rotate', ctx.opts);
  if (!remoteLink && tailnetIp === null) {
    print('');
    print('over SSH? forward the port, then open the link on your machine:');
    print(`ssh -L ${port}:127.0.0.1:${port} <host>`);
  }
}

/**
 * `pair start|rotate`: start the unified server (dashboard + data plane on one
 * port) with a fresh single-use pairing nonce. Only the nonce's hash reaches
 * the server, through a 0600 runtime file; the nonce never touches config or
 * logs, and a restart invalidates every printed link.
 */
export async function pairCommand(ctx: CliContext, args: string[] = []): Promise<void> {
  const sub = args[0] ?? 'start';
  if (sub === 'url') return pairUrlCommand(ctx);
  if (sub !== 'start' && sub !== 'rotate') {
    await uiCommand(ctx, args);
    return;
  }
  const raw = typeof ctx.flags.remote === 'string' ? ctx.flags.remote : 'auto';
  if (!['auto', 'tailscale', 'cloudflared', 'local'].includes(raw)) {
    fail('--remote must be auto, tailscale, cloudflared, or local', ctx.opts);
  }

  const tailnetIp = await tailscaleIp(ctx.runtime.process);
  const remote = raw === 'auto' ? (tailnetIp ? 'tailscale' : 'cloudflared') : raw;
  if (remote === 'tailscale' && !tailnetIp) fail('tailscale is not available', ctx.opts);
  const cfg = loadConfig(ctx.configFile, ctx.runtime);

  // A fresh nonce per run: stop a running server so its in-memory hash and
  // sessions are dropped and only the new link works.
  const existing = readService(ctx, 'proxy');
  if (isRunning(ctx, existing)) await stopService(ctx, 'proxy');

  const { nonce, record } = mintPairingSecret(ctx.runtime);
  record.expires_at = new Date(ctx.runtime.system.now() + PAIRING_TTL_MS).toISOString();
  writePairingRecord(ctx.runtime, ctx.paths, record);

  // The dashboard must be reachable from wherever the links point: tailnet
  // mode listens on all interfaces, local and cloudflared stay on loopback.
  const host = remote === 'tailscale' ? '0.0.0.0' : String(ctx.flags.host ?? cfg.host ?? '127.0.0.1');
  await startService(ctx, 'proxy', {
    entryArgs: ['__serve'],
    preferredPort: Number(ctx.flags.port ?? cfg.port ?? 7410),
    host,
    configFile: ctx.configFile,
  });
  const port = readService(ctx, 'proxy')?.port ?? Number(ctx.flags.port ?? cfg.port ?? 7410);
  const pair = encodeURIComponent(nonce);

  const local = `http://127.0.0.1:${port}/?pair=${pair}`;
  const tailnet = remote === 'tailscale' && tailnetIp ? `http://${tailnetIp}:${port}/?pair=${pair}` : null;

  let tunnel: string | null = null;
  if (remote === 'cloudflared') {
    const running = readService(ctx, 'cloudflared');
    if (!running) {
      await startService(ctx, 'cloudflared', {
        entryArgs: [],
        preferredPort: port,
        host: '127.0.0.1',
        command: { exec: 'cloudflared', args: ['tunnel', '--url', `http://127.0.0.1:${port}`] },
      });
    }
    let url = quickUrl(ctx);
    for (let i = 0; i < 10 && !url; i++) {
      await sleep(500);
      url = quickUrl(ctx);
    }
    tunnel = url ? `${url}/?pair=${pair}` : null;
  }

  if (ctx.opts.json) {
    print({ local, tailnet, tunnel, expires_at: record.expires_at, port }, ctx.opts);
    return;
  }

  print('');
  print('open a link to pair. links work once and expire in 5 minutes.');
  print('');
  print(`local   ${local}`);
  if (tailnet) print(`tailnet ${tailnet}`);
  if (tunnel) print(`tunnel  ${tunnel}`);
  else if (remote === 'cloudflared') print('tunnel  starting; run `ocproxy tunnel url` in a moment');

  // Only a remote surface is scannable from a phone: a QR of a loopback URL
  // points another device at itself. Remote mode prints the QR of the best
  // remote link; `--remote local` or plain `pair` skips it.
  const remoteLink = tunnel ?? tailnet;
  if (remoteLink && remote !== 'local') {
    print('');
    print(renderQrTerminal(remoteLink));
  }
  print('');
  print('scan the qr to pair from a phone; the nonce is single-use and never stored');
  print('over SSH? forward the port, then open the link on your machine:');
  print(`ssh -L ${port}:127.0.0.1:${port} <host>`);
}
