import { tailscaleIp, tailscaleStatus } from '@ocproxy/expose';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

export async function tailscaleCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'status';
  const run = ctx.runtime.process;

  if (sub === 'ip') {
    const ip = await tailscaleIp(run);
    if (!ip) fail('tailscale is not available', ctx.opts);
    print(ctx.opts.json ? { ip } : (ip as string), ctx.opts);
    return;
  }
  if (sub === 'status') {
    const status = await tailscaleStatus(run);
    if (!status) fail('tailscale is not available', ctx.opts);
    print(status as string, ctx.opts);
    return;
  }
  if (sub === 'serve') {
    const localPort = Number(ctx.flags['local-port'] ?? ctx.flags.port ?? 7410);
    const target = `http://127.0.0.1:${localPort}`;
    const serveArgs = ['serve', '--bg', ...(ctx.flags.http ? [`--http=${ctx.flags.http}`] : []), target];
    const result = await run.run('tailscale', serveArgs);
    if (result.exitCode !== 0) fail(result.stderr.trim() || 'tailscale serve failed', ctx.opts);
    ok(`tailscale is serving ${target}`, ctx.opts);
    if (result.stdout.trim()) print(result.stdout.trim(), ctx.opts);
    return;
  }
  if (sub === 'reset') {
    const result = await run.run('tailscale', ['serve', 'reset']);
    if (result.exitCode !== 0) fail(result.stderr.trim() || 'tailscale serve reset failed', ctx.opts);
    ok('tailscale serve config reset', ctx.opts);
    return;
  }
  if (sub === 'on' || sub === 'off') {
    const result = await run.run('tailscale', [sub === 'on' ? 'up' : 'down']);
    if (result.exitCode !== 0) fail(result.stderr.trim() || `tailscale ${sub} failed`, ctx.opts);
    ok(`tailscale ${sub}`, ctx.opts);
    return;
  }
  fail(`tailscale ${sub}: unknown subcommand`, ctx.opts);
}
