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
    const rows: Array<[string, string]> = [
      ['installed', version ? 'yes' : 'no'],
      ['version', version ?? 'not found'],
      ['logged in', loggedIn ? 'yes' : 'no'],
      ['next', !version ? 'install cloudflared' : loggedIn ? 'ocproxy tunnel start' : 'ocproxy cloudflare login'],
    ];
    if (ctx.opts.json) {
      if (!version) fail(INSTALL_HINT, ctx.opts);
      if (!loggedIn) fail('not logged in to Cloudflare (quick tunnels still work without login)', ctx.opts);
      show('cloudflare check', rows, ctx.opts, {
        installed: Boolean(version),
        version: version ?? null,
        logged_in: loggedIn,
      });
      return;
    }
    show('cloudflare check', rows, ctx.opts);
    if (!version) fail(INSTALL_HINT, ctx.opts);
    if (!loggedIn) fail('not logged in to Cloudflare (quick tunnels still work without login)', ctx.opts);
    return;
  }
  if (sub === 'login') {
    if (!version) fail(INSTALL_HINT, ctx.opts);
    const cert = certPath(ctx);
    let backup: string | null = null;
    if (ctx.runtime.fs.statKind(cert) === 'file') {
      backup = `${cert}.bak`;
      if (ctx.runtime.fs.statKind(backup) === 'file') backup = `${cert}.bak.${Date.now()}`;
      ctx.runtime.fs.rename(cert, backup);
    }
    if (!ctx.opts.json) print('starting cloudflared login: pick your zone in the browser (Ctrl-C to abort)…', ctx.opts);
    let code: number;
    try {
      code = await ctx.runtime.process.runInherit('cloudflared', ['tunnel', 'login']);
    } catch (e) {
      if (backup) {
        try {
          ctx.runtime.fs.rename(backup, cert);
        } catch {
          /* best effort */
        }
      }
      if (backup) {
        try {
          ctx.runtime.fs.rename(backup, cert);
        } catch {
          /* best effort */
        }
      }
      fail(String((e as Error).message), ctx.opts);
    }
    if (code !== 0 || ctx.runtime.fs.statKind(cert) !== 'file') {
      if (backup) {
        try {
          ctx.runtime.fs.rename(backup, cert);
        } catch {
          /* best effort */
        }
      }
      if (code !== 0) {
        const probe = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
        const explained = formatCliFailure('cloudflared', probe);
        fail(explained ?? `cloudflared tunnel login exited ${code}`, ctx.opts);
      }
      fail('cloudflared login did not create a new cert.pem', ctx.opts);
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
