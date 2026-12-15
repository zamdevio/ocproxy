import { cloudflaredVersion, formatCliFailure } from '@ocproxy/core';
import { fail, print, show } from '../output';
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
    if (!version) fail('cloudflared not found. install it, then run: ocproxy cloudflare check', ctx.opts);
    show('cloudflare version', [['version', version as string]], ctx.opts, { version });
    return;
  }
  if (sub === 'check') {
    const loggedIn = ctx.runtime.fs.statKind(certPath(ctx)) === 'file';
    show(
      'cloudflare check',
      [
        ['installed', version ? 'yes' : 'no'],
        ['version', version ?? 'not found'],
        ['logged in', loggedIn ? 'yes' : 'no'],
        ['next', !version ? 'install cloudflared' : loggedIn ? 'ocproxy tunnel start' : 'ocproxy cloudflare login'],
      ],
      ctx.opts,
      { installed: Boolean(version), version: version ?? null, logged_in: loggedIn },
    );
    if (!version) fail(INSTALL_HINT, ctx.opts);
    if (!loggedIn && !ctx.opts.json && !ctx.opts.quiet) {
      print('quick tunnels work without login; named tunnels need it', ctx.opts);
    }
    return;
  }
  if (sub === 'login') {
    if (!version) fail(INSTALL_HINT, ctx.opts);
    if (!ctx.opts.json) print('starting cloudflared login: pick your zone in the browser (Ctrl-C to abort)…', ctx.opts);
    const code = await ctx.runtime.process.runInherit('cloudflared', ['tunnel', 'login']);
    if (code !== 0) {
      const probe = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
      const explained = formatCliFailure('cloudflared', probe);
      fail(explained ?? `cloudflared tunnel login exited ${code}`, ctx.opts);
    }
    show(
      'cloudflare login',
      [
        ['result', 'logged in'],
        ['next', 'ocproxy cloudflare check'],
      ],
      ctx.opts,
      { result: 'logged in', next: 'ocproxy cloudflare check' },
    );
    return;
  }
  if (sub === 'install') {
    if (version) {
      show(
        'cloudflare install',
        [
          ['result', 'already present'],
          ['version', version],
        ],
        ctx.opts,
        { installed: true, version },
      );
      return;
    }
    fail(INSTALL_HINT, ctx.opts);
  }
  fail(`cloudflare ${sub}: unknown subcommand`, ctx.opts);
}
