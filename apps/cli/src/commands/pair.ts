import { createConfigStore, mintAdminToken } from '@ocproxy/core';
import { tailscaleIp } from '@ocproxy/expose';
import { fail, print } from '../output';
import { logFile, readService, startService } from '../services';
import type { CliContext } from '../types';
import { uiCommand } from './ui';

const TTL_MS = 5 * 60 * 1000;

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

export async function pairCommand(ctx: CliContext, args: string[] = []): Promise<void> {
  const sub = args[0] ?? 'start';
  if (sub !== 'start') {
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

  // Fresh dashboard token on every run, valid for five minutes.
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const minted = mintAdminToken(ctx.runtime);
  const expiresAt = new Date(ctx.runtime.system.now() + TTL_MS).toISOString();
  store.update((draft) => {
    draft.ui = {
      ...draft.ui,
      token_hash: minted.token_hash,
      token_prefix: minted.token_prefix,
      token_expires_at: expiresAt,
    };
    if (draft.ui) draft.ui.token = undefined;
  });

  const host = remote === 'tailscale' && tailnetIp ? tailnetIp : '127.0.0.1';
  await startService(ctx, 'ui', {
    entryArgs: ['__ui-serve'],
    preferredPort: Number(ctx.flags.port ?? 7411),
    host,
  });
  const port = readService(ctx, 'ui')?.port ?? Number(ctx.flags.port ?? 7411);
  const token = encodeURIComponent(minted.token);

  print(`token   ${minted.token}`, ctx.opts);
  print(`expires ${expiresAt} (5 minutes)`, ctx.opts);
  print(`local   http://127.0.0.1:${port}/?token=${token}`, ctx.opts);

  if (remote === 'tailscale') {
    print(`tailnet http://${tailnetIp}:${port}/?token=${token}`, ctx.opts);
    return;
  }

  const tunnelRunning = readService(ctx, 'cloudflared');
  if (!tunnelRunning) {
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
  if (!url) {
    print('tunnel  starting; run `ocproxy tunnel url` in a moment', ctx.opts);
    return;
  }
  print(`remote  ${url}/?token=${token}`, ctx.opts);
}
