import { tailscaleIp, tailscaleStatus } from '@ocproxy/expose';
import { fail, print } from '../output';
import type { CliContext } from '../types';

export async function tailscaleCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'status';
  if (sub === 'ip') {
    const ip = await tailscaleIp(ctx.runtime.process);
    if (!ip) fail('tailscale is not available', ctx.opts);
    print(ctx.opts.json ? { ip } : (ip as string), ctx.opts);
    return;
  }
  if (sub === 'status') {
    const status = await tailscaleStatus(ctx.runtime.process);
    if (!status) fail('tailscale is not available', ctx.opts);
    print(status as string, ctx.opts);
    return;
  }
  fail(`tailscale ${sub}: planned, not implemented yet`, ctx.opts);
}
