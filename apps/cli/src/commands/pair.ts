import { PAIRING_TTL_MS, mintPairingSecret, writePairingRecord } from '@ocproxy/core';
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
 * `pair start|rotate`: mint a fresh single-use pairing nonce, hand only its
 * hash to the dashboard process through a 0600 runtime file, print the links
 * and a QR code. The nonce never touches config; the dashboard deletes the
 * file once it has loaded the hash, so a restart invalidates every link.
 */
/**
 * `pair url`: print the current reachability URLs of a running dashboard
 * without minting anything. Fresh single-use links come from `pair rotate`.
 */
async function pairUrlCommand(ctx: CliContext): Promise<void> {
  const record = readService(ctx, 'ui');
  if (!isRunning(ctx, record)) fail('ui is not running: run `ocproxy pair`', ctx.opts);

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
  print('a fresh single-use pairing link: ocproxy pair rotate', ctx.opts);
}

export async function pairCommand(ctx: CliContext, args: string[] = []): Promise<void> {
  const sub = args[0] ?? 'start';
  if (sub === 'url') return pairUrlCommand(ctx);
  if (sub !== 'start' && sub !== 'rotate') {
    await uiCommand(ctx, args);
    return;
  }
  const raw = typeof ctx.flags.remote === 'string' ? ctx.flags.remote : 'auto';
  if (!['auto', 'tailscale', 'cloudflared'].includes(raw)) {
    fail('--remote must be auto, tailscale, or cloudflared', ctx.opts);
  }

  const tailnetIp = await tailscaleIp(ctx.runtime.process);
  const remote = raw === 'auto' ? (tailnetIp ? 'tailscale' : 'cloudflared') : raw;
  if (remote === 'tailscale' && !tailnetIp) fail('tailscale is not available', ctx.opts);

  // A fresh nonce per run: stop a running dashboard so its in-memory hash and
  // sessions are dropped and only the new link works.
  const existing = readService(ctx, 'ui');
  if (isRunning(ctx, existing)) await stopService(ctx, 'ui');

  const { nonce, record } = mintPairingSecret(ctx.runtime);
  record.expires_at = new Date(ctx.runtime.system.now() + PAIRING_TTL_MS).toISOString();
  writePairingRecord(ctx.runtime, ctx.paths, record);

  const host = remote === 'tailscale' && tailnetIp ? tailnetIp : '127.0.0.1';
  await startService(ctx, 'ui', {
    entryArgs: ['__ui-serve'],
    preferredPort: Number(ctx.flags.port ?? 7411),
    host,
  });
  const port = readService(ctx, 'ui')?.port ?? Number(ctx.flags.port ?? 7411);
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

  print(`expires ${record.expires_at} (single use, 5 minutes)`);
  print(`local   ${local}`);
  if (tailnet) print(`tailnet ${tailnet}`);
  if (tunnel) print(`tunnel  ${tunnel}`);
  else if (remote === 'cloudflared') print('tunnel  starting; run `ocproxy tunnel url` in a moment');

  print('');
  print(renderQrTerminal(local));
  print('');
  print('open a link or scan the code; the nonce is single-use and never stored');
}
