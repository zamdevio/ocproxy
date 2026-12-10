import { cloudflaredVersion, formatCliFailure } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

/**
 * `ocproxy cloudflare` wraps the cloudflared binary (we spawn theirs). The
 * dashboard/tunnel commands live under `ocproxy tunnel`; this is the binary
 * surface: detect, version, login.
 */

const INSTALL_HINT =
  'install cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ (or your package manager)';

function certPath(ctx: CliContext): string {
  return ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', 'cert.pem');
}

export async function cloudflareCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'check';
  const version = await cloudflaredVersion(ctx.runtime.process);

  if (sub === 'version') {
    if (!version) fail('cloudflared not found', ctx.opts);
    print(version as string, ctx.opts);
    return;
  }
  if (sub === 'check') {
    const loggedIn = ctx.runtime.fs.statKind(certPath(ctx)) === 'file';
    if (ctx.opts.json) {
      print({ installed: Boolean(version), version: version ?? null, loggedIn }, ctx.opts);
      return;
    }
    print(`cloudflared  ${version ?? 'not found'}`, ctx.opts);
    print(`login        ${loggedIn ? 'yes' : 'no (ocproxy cloudflare login)'}`, ctx.opts);
    if (!version) fail(INSTALL_HINT, ctx.opts);
    if (!loggedIn) {
      print('quick tunnels work without login; named tunnels need it', ctx.opts);
      return;
    }
    ok('cloudflared ready', ctx.opts);
    return;
  }
  if (sub === 'login') {
    if (!version) fail(INSTALL_HINT, ctx.opts);
    ok('starting cloudflared login: pick your zone in the browser (Ctrl-C to abort)…', ctx.opts);
    const code = await ctx.runtime.process.runInherit('cloudflared', ['tunnel', 'login']);
    if (code !== 0) {
      const probe = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
      const explained = formatCliFailure('cloudflared', probe);
      fail(explained ?? `cloudflared tunnel login exited ${code}`, ctx.opts);
    }
    ok('cloudflared logged in', ctx.opts);
    return;
  }
  if (sub === 'install') {
    fail(INSTALL_HINT, ctx.opts);
  }
  fail(`cloudflare ${sub}: unknown subcommand`, ctx.opts);
}
