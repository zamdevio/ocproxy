import { formatCliFailure, tailscaleIp } from '@ocproxy/core';
import { controlOrFail } from '../control';
import { fail, print, show } from '../output';
import { readService, stopService } from '../services';
import { unexposeSessionsRow } from '../session-control';
import {
  type ProxyBind,
  type ServeHandler,
  type TailscaleState,
  removeOcproxyServe,
  tailscaleInstalled,
  tailscaleOff,
  tailscaleOn,
  tailscaleState,
} from '../tailscale-control';
import type { CliContext } from '../types';
import { serviceStart } from './service';

/**
 * `ocproxy tailscale` wraps the tailscale CLI (we spawn theirs; we do not
 * reimplement it). `status` is read-only; `on` connects without re-publishing
 * serve; `off` removes ocproxy's serve handler, disconnects, and moves the
 * proxy back to config.host when pairing had opened it up.
 */

const INSTALL_HINT = 'install tailscale first: https://tailscale.com/download (or your package manager)';

/** Fail with the classified reason when the spawned CLI explains itself. */
function cliFail(
  ctx: CliContext,
  result: { exitCode: number; stdout: string; stderr: string },
  fallback: string,
): never {
  const explained = formatCliFailure('tailscale', result);
  return fail(explained ?? (result.stderr.trim() || fallback), ctx.opts);
}

function flagOn(ctx: CliContext, name: string): boolean {
  return ctx.flags[name] === true || ctx.flags[name] === 'true';
}

function bindText(proxy: ProxyBind): string {
  if (!proxy.running) return `stopped (config ${proxy.configured_host})`;
  if (proxy.host === proxy.configured_host) return `${proxy.host} (config)`;
  return `${proxy.host} (config ${proxy.configured_host}${proxy.bind_reason ? `, ${proxy.bind_reason}` : ''})`;
}

function serveText(state: TailscaleState): string {
  if (!state.serve_url) return 'off';
  const target = state.serve_port === null ? '' : ` -> 127.0.0.1:${state.serve_port}`;
  const mismatch = state.serve_matches_port === false ? ` (proxy runs on ${state.proxy.port})` : '';
  const dormant = state.state === 'Running' ? '' : ' (configured; tailnet down)';
  return `${state.serve_url}${target}${mismatch}${dormant}`;
}

function nextStep(state: TailscaleState): string {
  if (state.state !== 'Running')
    return state.state === 'NeedsLogin' ? 'ocproxy tailscale login' : 'ocproxy tailscale on';
  if (state.proxy.rebind_suggested)
    return `ocproxy service restart (back to ${state.proxy.configured_host}; pairing links change)`;
  if (state.serve_matches_port === false) return 'ocproxy tailscale serve';
  return 'ocproxy pair start --remote tailscale';
}

/** Restart the proxy on config.host (silently); returns the new record. */
async function rebindProxy(ctx: CliContext) {
  const silent = ctx.opts.silent;
  ctx.opts.silent = true;
  try {
    await stopService(ctx, 'proxy');
    await serviceStart(ctx);
  } finally {
    ctx.opts.silent = silent;
  }
  return readService(ctx, 'proxy');
}

function handlerList(handlers: ServeHandler[]): string {
  return handlers.map((h) => h.url).join(', ') || '-';
}

export async function tailscaleCommand(ctx: CliContext, args: string[]): Promise<void> {
  let sub = args[0] ?? 'status';
  if (sub === 'up') sub = 'on';
  if (sub === 'down') sub = 'off';
  if (sub === 'serve-start') sub = 'serve';
  if (sub === 'unserve') sub = 'serve-stop';
  const run = ctx.runtime.process;

  if (!(await tailscaleInstalled(run))) fail(INSTALL_HINT, ctx.opts);

  if (sub === 'status') {
    const state = await tailscaleState(ctx);
    const rows: Array<[string, string]> = [
      ['state', state.state ?? 'unknown'],
      ['device', `${state.device ?? '-'}${state.ip ? ` (${state.ip})` : ''}`],
      ['tailnet', state.tailnet ?? '-'],
      ['peers', String(state.peers)],
      ['serve', serveText(state)],
    ];
    if (state.stale_serve.length > 0)
      rows.push([
        'stale serve',
        `${handlerList(state.stale_serve)} (old device name; tailscale serve reset clears it)`,
      ]);
    rows.push(['proxy bind', bindText(state.proxy)], ['port', String(state.proxy.port)], ['next', nextStep(state)]);
    show('tailscale status', rows, ctx.opts, {
      logged_in: state.state === 'Running',
      ...state,
      tailnet_ip: state.ip,
      next: nextStep(state),
    });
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
  if (sub === 'serve-stop') {
    const result = await removeOcproxyServe(ctx);
    if (result.error && result.removed.length === 0) fail(result.error, ctx.opts);
    show(
      'tailscale serve-stop',
      [
        ['removed', handlerList(result.removed)],
        ['remaining', handlerList(result.remaining)],
        ['next', 'ocproxy tailscale status'],
      ],
      ctx.opts,
      { removed: result.removed, remaining: result.remaining, error: result.error },
    );
    return;
  }
  if (sub === 'reset') {
    const result = await run.run('tailscale', ['serve', 'reset']);
    if (result.exitCode !== 0) cliFail(ctx, result, 'tailscale serve reset failed');
    show(
      'tailscale reset',
      [
        ['serve', 'all handlers on this machine cleared'],
        ['next', 'ocproxy tailscale status'],
      ],
      ctx.opts,
      { serve: 'cleared', scope: 'all' },
    );
    return;
  }
  if (sub === 'on') {
    const { login_url, state } = await controlOrFail(ctx, () => tailscaleOn(ctx));
    if (login_url) print(`login needed: open ${login_url}`, ctx.opts);
    show(
      'tailscale on',
      [
        ['state', state.state ?? 'unknown'],
        ['serve', serveText(state)],
        ['next', state.serve_url ? 'ocproxy tailscale status' : 'ocproxy pair start --serve (publishes HTTPS again)'],
      ],
      ctx.opts,
      { enabled: true, state: state.state, login_url, serve: state.serve_url },
    );
    return;
  }
  if (sub === 'off') {
    if (!ctx.opts.json && !ctx.opts.quiet && !flagOn(ctx, 'keep-tailnet'))
      process.stderr.write("[ocproxy] [ok] removing ocproxy's serve handler, then disconnecting the tailnet\n");
    const result = await controlOrFail(ctx, () => tailscaleOff(ctx, { keepTailnet: flagOn(ctx, 'keep-tailnet') }));
    // Before any rebind: the running service owns the session list.
    const sessions = await unexposeSessionsRow(ctx, 'tailscale');
    let rebound: string | null = null;
    if (result.proxy.rebind_suggested && !flagOn(ctx, 'keep-bind')) {
      const record = await rebindProxy(ctx);
      rebound = record ? `${record.host}:${record.port}` : null;
    }
    const rows: Array<[string, string]> = [
      ['serve removed', handlerList(result.serve_removed)],
      ['tailnet', result.reconnected ? `${result.tailnet} (reconnected briefly to remove serve)` : result.tailnet],
    ];
    if (result.serve_remaining.length > 0)
      rows.push(['serve left', `${handlerList(result.serve_remaining)} (tailscale serve reset clears it)`]);
    if (result.serve_error) rows.push(['serve error', result.serve_error]);
    rows.push([
      'proxy bind',
      rebound
        ? `rebound to ${rebound} (pairing links reissued: ocproxy pair rotate)`
        : result.proxy.rebind_suggested
          ? `${result.proxy.host} kept (--keep-bind)`
          : bindText(result.proxy),
    ]);
    if (sessions) rows.push(sessions);
    show('tailscale off', rows, ctx.opts, {
      enabled: result.tailnet === 'kept',
      ...result,
      rebound,
      sessions: sessions?.[1] ?? null,
    });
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
