import { createConfigStore, mintAdminToken } from '@ocproxy/core';
import { tailscaleIp } from '@ocproxy/expose';
import { fail, print } from '../output';
import { readService, startService } from '../services';
import type { CliContext } from '../types';

export async function pairCommand(ctx: CliContext): Promise<void> {
  const remote = typeof ctx.flags.remote === 'string' ? ctx.flags.remote : undefined;
  if (remote && remote !== 'tailscale' && remote !== 'cloudflared') {
    fail('--remote must be tailscale or cloudflared', ctx.opts);
  }

  // Fresh dashboard token for every pairing run; older ones stop working.
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const minted = mintAdminToken(ctx.runtime);
  store.update((draft) => {
    draft.ui = { ...draft.ui, token_hash: minted.token_hash, token_prefix: minted.token_prefix };
    if (draft.ui) draft.ui.token = undefined;
  });

  await startService(ctx, 'ui', {
    entryArgs: ['__ui-serve'],
    preferredPort: Number(ctx.flags.port ?? 7411),
    host: '127.0.0.1',
  });
  const port = readService(ctx, 'ui')?.port ?? Number(ctx.flags.port ?? 7411);

  print(`token  ${minted.token}`, ctx.opts);
  print(`local  http://127.0.0.1:${port}`, ctx.opts);

  if (remote === 'tailscale') {
    const ip = await tailscaleIp(ctx.runtime.process);
    if (!ip) fail('tailscale is not available', ctx.opts);
    print(`tailnet  http://${ip}:${port}`, ctx.opts);
  } else if (remote === 'cloudflared') {
    print(`tunnel   ocproxy tunnel start --quick --proxy-port ${port}`, ctx.opts);
    print('         then: ocproxy tunnel url', ctx.opts);
  } else {
    print('remote   pass --remote tailscale|cloudflared to expose it', ctx.opts);
  }
}
