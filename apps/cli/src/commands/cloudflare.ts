import { cloudflaredVersion } from '@ocproxy/expose';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

export async function cloudflareCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'check';
  const version = await cloudflaredVersion(ctx.runtime.process);

  if (sub === 'version') {
    if (!version) fail('cloudflared not found', ctx.opts);
    print(version as string, ctx.opts);
    return;
  }
  if (sub === 'check') {
    if (!version) fail('cloudflared not found (install it from Cloudflare)', ctx.opts);
    ok(version as string, ctx.opts);
    return;
  }
  if (sub === 'install') {
    fail(
      'install cloudflared from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/',
      ctx.opts,
    );
  }
  fail(`cloudflare ${sub}: unknown subcommand`, ctx.opts);
}
