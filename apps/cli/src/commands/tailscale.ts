import { formatCliFailure, tailscaleIp, tailscaleStatus } from '@ocproxy/core';
import { fail, print, show } from '../output';
import { readService } from '../services';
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

function summarizeRows(status: TailscaleJson, serve: string | null, port: number): Array<[string, string]> {
  const self = status.Self ?? {};
  const ips = (self.TailscaleIPs ?? []).join(', ');
  const rows: Array<[string, string]> = [
    ['installed', 'yes'],
    ['logged in', status.BackendState === 'Running' ? 'yes' : 'no'],
    ['state', status.BackendState ?? 'unknown'],
    ['device', `${self.HostName ?? '-'}${ips ? ` (${ips})` : ''}`],
    ['tailnet ip', ips || '-'],
    ['tailnet', status.CurrentTailnet?.MagicDNSName ?? status.CurrentTailnet?.Name ?? '-'],
    ['peers', String(Object.keys(status.Peer ?? {}).length)],
    ['serve', serve ?? 'off'],
    ['port', String(port)],
  ];
  if (status.ExitNodeStatus)
    rows.push(['exit node', (status.ExitNodeStatus.TailscaleIPs ?? []).join(', ') || 'active']);
  return rows;
}

function loginUrl(output: string): string | undefined {
  return output.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0];
}

export async function tailscaleCommand(ctx: CliContext, args: string[]): Promise<void> {
  let sub = args[0] ?? 'status';
  if (sub === 'up') sub = 'on';
  if (sub === 'down') sub = 'off';
  if (sub === 'serve-start') sub = 'serve';
  if (sub === 'serve-stop') sub = 'reset';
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
    const serve = await tailscaleServeUrl(run);
    const port = readService(ctx, 'proxy')?.port ?? 7410;
    const self = status.Self ?? {};
    show('tailscale status', summarizeRows(status, serve, port), ctx.opts, {
      installed: true,
      logged_in: status.BackendState === 'Running',
      state: status.BackendState ?? 'unknown',
      tailnet_ip: self.TailscaleIPs?.[0] ?? null,
      ips: self.TailscaleIPs ?? [],
      serve,
      port,
      device: self.HostName ?? null,
      tailnet: status.CurrentTailnet?.MagicDNSName ?? status.CurrentTailnet?.Name ?? null,
      peers: Object.keys(status.Peer ?? {}).length,
    });
    if (status.BackendState !== 'Running') {
      fail('tailscale is not running yet; finish login with: ocproxy tailscale login', ctx.opts);
    }
    return;
  }
  if (sub === 'login') {
    if (!ctx.opts.json) print('starting tailscale login (Ctrl-C to abort)…', ctx.opts);
    const code = await run.runInherit('tailscale', ['up']);
    if (code !== 0) fail(`tailscale up exited ${code} (see above for the reason)`, ctx.opts);
    show(
      'tailscale login',
      [
        ['result', 'ok'],
        ['next', 'ocproxy tailscale status'],
      ],
      ctx.opts,
      { result: 'ok', next: 'ocproxy tailscale status' },
    );
    return;
  }
  if (sub === 'ip') {
    const ip = await tailscaleIp(run);
    if (!ip) fail('tailscale has no IP yet; run: ocproxy tailscale login', ctx.opts);
    show('tailscale ip', [['ip', ip as string]], ctx.opts, { ip });
    return;
  }
  if (sub === 'serve') {
    // Serve the *running* proxy (fall back to the config/default port), not a
    // stale default: pairing links and the HTTPS surface must agree.
    const runningPort = readService(ctx, 'proxy');
    const localPort = Number(ctx.flags['local-port'] ?? ctx.flags.port ?? runningPort?.port ?? 7410);
    const target = `http://127.0.0.1:${localPort}`;
    const serveArgs = ['serve', '--bg', ...(ctx.flags.http ? [`--http=${ctx.flags.http}`] : []), target];
    const result = await run.run('tailscale', serveArgs, { timeoutMs: 8000 });
    const out = `${result.stdout}\n${result.stderr}`.trim();
    if (out && !ctx.opts.json) print(out, ctx.opts);
    const needsEnable = /serve is not enabled|login\.tailscale\.com/i.test(out);
    if (needsEnable) {
      show(
        'tailscale serve',
        [
          ['result', 'needs enable'],
          ['target', target],
          ['next', 'open the enable URL, then ocproxy tailscale serve'],
        ],
        ctx.opts,
        { enabled: false, target, host: '127.0.0.1', port: localPort },
      );
      return;
    }
    if (result.exitCode !== 0 && result.exitCode !== 124 && result.exitCode !== 143)
      cliFail(ctx, result, 'tailscale serve failed');
    const serveUrl = await tailscaleServeUrl(run);
    show(
      'tailscale serve',
      [
        ['url', serveUrl ?? target],
        ['host', '127.0.0.1'],
        ['port', String(localPort)],
      ],
      ctx.opts,
      { url: serveUrl, host: '127.0.0.1', port: localPort, target },
    );
    return;
  }
  if (sub === 'reset') {
    const result = await run.run('tailscale', ['serve', 'reset']);
    if (result.exitCode !== 0) cliFail(ctx, result, 'tailscale serve reset failed');
    show(
      'tailscale reset',
      [
        ['serve', 'cleared'],
        ['next', 'ocproxy tailscale status'],
      ],
      ctx.opts,
      { serve: 'cleared' },
    );
    return;
  }
  if (sub === 'on' || sub === 'off') {
    const result = await run.run('tailscale', [sub === 'on' ? 'up' : 'down']);
    if (result.exitCode !== 0) cliFail(ctx, result, `tailscale ${sub} failed`);
    show(
      `tailscale ${sub}`,
      [
        ['state', sub === 'on' ? 'enabled' : 'disabled'],
        ['next', 'ocproxy tailscale status'],
      ],
      ctx.opts,
      { enabled: sub === 'on' },
    );
    return;
  }
  fail(`tailscale ${sub}: unknown subcommand`, ctx.opts);
}

/**
 * HTTPS URL tailscale serve exposes for the proxy (if one is configured), so
 * every pairing surface (local, direct tailnet, serve domain) can carry the
 * same single-use `?pair=` nonce.
 */
export async function ensureTailscaleServe(
  ctx: CliContext,
  port: number,
): Promise<{ url: string | null; elapsed_ms: number; detail: string | null }> {
  const started = Date.now();
  if (!ctx.opts.json && !ctx.opts.quiet) {
    process.stderr.write(
      `[ocproxy] [ok] starting tailscale serve for 127.0.0.1:${port}; this usually takes a few seconds\n`,
    );
  }
  const target = `http://127.0.0.1:${port}`;
  const result = await ctx.runtime.process.run('tailscale', ['serve', '--bg', target], { timeoutMs: 12_000 });
  const out = `${result.stdout}\n${result.stderr}`.trim();
  if (/serve is not enabled|login\.tailscale\.com/i.test(out)) {
    return { url: null, elapsed_ms: Date.now() - started, detail: out || 'tailscale serve needs to be enabled' };
  }
  if (result.exitCode !== 0 && result.exitCode !== 124 && result.exitCode !== 143) {
    return {
      url: null,
      elapsed_ms: Date.now() - started,
      detail: out || `tailscale serve exited ${result.exitCode}`,
    };
  }
  let url = await tailscaleServeUrl(ctx.runtime.process);
  for (let i = 0; i < 10 && !url; i++) {
    if (!ctx.opts.json && !ctx.opts.quiet && i > 0 && i % 2 === 0) {
      process.stderr.write(
        `[ocproxy] [ok] still waiting for the serve URL (${Math.round((Date.now() - started) / 1000)}s)\n`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    url = await tailscaleServeUrl(ctx.runtime.process);
  }
  const elapsed = Date.now() - started;
  if (url && !ctx.opts.json && !ctx.opts.quiet) {
    process.stderr.write(`[ocproxy] [ok] serve ready in ${Math.max(1, Math.round(elapsed / 1000))} seconds\n`);
  }
  return { url, elapsed_ms: elapsed, detail: url ? null : out || 'serve URL is not ready yet' };
}

export async function tailscaleServeTargetPort(run: CliContext['runtime']['process']): Promise<number | null> {
  try {
    const result = await run.run('tailscale', ['serve', 'status'], { timeoutMs: 5000 });
    if (result.exitCode !== 0) return null;
    const text = `${result.stdout}\n${result.stderr}`;
    const match = text.match(/127\.0\.0\.1:(\d+)/);
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

export async function tailscaleServeUrl(run: CliContext['runtime']['process']): Promise<string | null> {
  try {
    const result = await run.run('tailscale', ['serve', 'status'], { timeoutMs: 5000 });
    if (result.exitCode !== 0) return null;
    const text = `${result.stdout}\n${result.stderr}`;
    const match = text.match(/https:\/\/\S+\.ts\.net/i);
    return match ? (match[0] as string).replace(/[),.;]+$/, '') : null;
  } catch {
    return null;
  }
}
