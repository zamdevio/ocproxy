import { createConfigStore, loadConfig } from '@ocproxy/core';
import { cloudflaredAvailable, tailscaleIp } from '@ocproxy/expose';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

export async function exposeCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'status';
  if (sub === 'status') {
    const cfg = loadConfig(ctx.configFile, ctx.runtime);
    const mode = cfg.expose?.mode ?? 'local';
    const ts = await tailscaleIp(ctx.runtime.process);
    const cf = await cloudflaredAvailable(ctx.runtime.process);
    print(
      ctx.opts.json
        ? { mode, tailscale: ts, cloudflared: cf }
        : `mode: ${mode}\ntailscale: ${ts ?? 'not available'}\ncloudflared: ${cf ? 'available' : 'not available'}`,
      ctx.opts,
    );
    return;
  }
  if (sub === 'use') {
    const mode = args[1];
    if (mode !== 'local' && mode !== 'tailscale' && mode !== 'cloudflared') {
      fail('usage: ocproxy expose use <local|tailscale|cloudflared>', ctx.opts);
    }
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    store.update((draft) => {
      draft.expose = { mode };
    });
    ok(`exposure mode set to ${mode}`, ctx.opts);
    return;
  }
  fail(`expose ${sub}: planned, not implemented yet`, ctx.opts);
}
