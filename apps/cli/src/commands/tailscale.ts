import { formatCliFailure, tailscaleIp, tailscaleStatus } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

/**
 * `ocproxy tailscale` wraps the tailscale CLI (we spawn theirs; we do not
 * reimplement it). `status` detects the binary, brings the tailnet up when it
 * is down, and prints a summary; `login` is interactive.
 */

interface TailscaleJson {
  BackendState?: string;
  Self?: { HostName?: string; TailscaleIPs?: string[]; DNSName?: string; Online?: boolean };
  CurrentTailnet?: { MagicDNSName?: string; Name?: string };
  Peer?: Record<string, unknown>;
  ExitNodeStatus?: { TailscaleIPs?: string[] };
}

const INSTALL_HINT = 'install tailscale first: https://tailscale.com/download (or your package manager)';

async function binaryAvailable(ctx: CliContext): Promise<boolean> {
  try {
    const result = await ctx.runtime.process.run('tailscale', ['version'], { timeoutMs: 5000 });
    return result.exitCode === 0;
  } catch {
    return false;
  }
}

/** Fail with the classified reason when the spawned CLI explains itself. */
function cliFail(
  ctx: CliContext,
  result: { exitCode: number; stdout: string; stderr: string },
  fallback: string,
): never {
  const explained = formatCliFailure('tailscale', result);
  return fail(explained ?? (result.stderr.trim() || fallback), ctx.opts);
}

async function readStatus(ctx: CliContext): Promise<TailscaleJson | null> {
  const raw = await tailscaleStatus(ctx.runtime.process);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as TailscaleJson;
  } catch {
    return null;
  }
}

function summarize(status: TailscaleJson): string {
  const self = status.Self ?? {};
  const ips = (self.TailscaleIPs ?? []).join(', ');
  const lines = [
    `state      ${status.BackendState ?? 'unknown'}`,
    `device     ${self.HostName ?? '-'}${ips ? `  (${ips})` : ''}`,
    `tailnet    ${status.CurrentTailnet?.MagicDNSName ?? status.CurrentTailnet?.Name ?? '-'}`,
    `peers      ${Object.keys(status.Peer ?? {}).length}`,
  ];
  if (status.ExitNodeStatus)
    lines.push(`exit node  ${(status.ExitNodeStatus.TailscaleIPs ?? []).join(', ') || 'active'}`);
  return lines.join('\n');
}

function loginUrl(output: string): string | undefined {
  return output.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0];
}

export async function tailscaleCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'status';
  const run = ctx.runtime.process;

  if (!(await binaryAvailable(ctx))) {
    if (sub === 'status' || sub === 'ip' || sub === 'login') fail(INSTALL_HINT, ctx.opts);
  }

  if (sub === 'status') {
    let status = await readStatus(ctx);
    if (!status || status.BackendState !== 'Running') {
      // Auto-detect: bring it up once, show the login URL if it asks for one.
      if (!ctx.opts.quiet) print('tailscale is not connected; bringing it up…', ctx.opts);
      const up = await run.run('tailscale', ['up'], { timeoutMs: 20_000 });
      const url = loginUrl(`${up.stdout}\n${up.stderr}`);
      if (url) print(`login needed: open ${url}`, ctx.opts);
      else if (up.exitCode !== 0) {
        const explained = formatCliFailure('tailscale', up);
        if (explained) print(explained, ctx.opts);
      }
      status = await readStatus(ctx);
    }
    if (!status) fail('tailscale status unavailable', ctx.opts);
    if (ctx.opts.json) print(status, ctx.opts);
    else print(summarize(status), ctx.opts);
    if (status.BackendState !== 'Running') {
      fail('tailscale is not running yet; finish login with: ocproxy tailscale login', ctx.opts);
    }
    return;
  }
  if (sub === 'login') {
    ok('starting tailscale login (Ctrl-C to abort)…', ctx.opts);
    const code = await run.runInherit('tailscale', ['up']);
    if (code !== 0) fail(`tailscale up exited ${code} (see above for the reason)`, ctx.opts);
    return;
  }
  if (sub === 'ip') {
    const ip = await tailscaleIp(run);
    if (!ip) fail('tailscale has no IP yet; run: ocproxy tailscale login', ctx.opts);
    print(ctx.opts.json ? { ip } : (ip as string), ctx.opts);
    return;
  }
  if (sub === 'serve') {
    const localPort = Number(ctx.flags['local-port'] ?? ctx.flags.port ?? 7410);
    const target = `http://127.0.0.1:${localPort}`;
    const serveArgs = ['serve', '--bg', ...(ctx.flags.http ? [`--http=${ctx.flags.http}`] : []), target];
    const result = await run.run('tailscale', serveArgs);
    if (result.exitCode !== 0) cliFail(ctx, result, 'tailscale serve failed');
    ok(`tailscale is serving ${target}`, ctx.opts);
    if (result.stdout.trim()) print(result.stdout.trim(), ctx.opts);
    return;
  }
  if (sub === 'reset') {
    const result = await run.run('tailscale', ['serve', 'reset']);
    if (result.exitCode !== 0) cliFail(ctx, result, 'tailscale serve reset failed');
    ok('tailscale serve config reset', ctx.opts);
    return;
  }
  if (sub === 'on' || sub === 'off') {
    const result = await run.run('tailscale', [sub === 'on' ? 'up' : 'down']);
    if (result.exitCode !== 0) cliFail(ctx, result, `tailscale ${sub} failed`);
    ok(`tailscale ${sub}`, ctx.opts);
    return;
  }
  fail(`tailscale ${sub}: unknown subcommand`, ctx.opts);
}
