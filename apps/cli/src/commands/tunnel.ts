import { formatCliFailure } from '@ocproxy/core';
import { controlOrFail } from '../control';
import { fail, print, show, showTable } from '../output';
import { logFile, startService } from '../services';
import { unexposeSessionsRow } from '../session-control';
import {
  certPath,
  ensureTunnel,
  freshTunnelLog,
  proxyPortOf,
  routeTunnelDns,
  saveTunnelConfig,
  stopTunnel,
  tunnelCommandArgs,
  tunnelConfig,
  tunnelState,
  useTunnel,
} from '../tunnel-control';
import type { CliContext } from '../types';

function flag(ctx: CliContext, name: string): boolean {
  return ctx.flags[name] === true || ctx.flags[name] === 'true';
}

export async function tunnelCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'status';

  if (sub === 'status' || sub === 'get') {
    const state = tunnelState(ctx);
    show(
      'tunnel status',
      [
        ['running', state.running ? 'yes' : 'no'],
        ['mode', state.mode ?? '-'],
        ['configured', state.configured_mode],
        ['pid', state.pid === null ? '-' : String(state.pid)],
        ['port', String(state.port)],
        ['connections', state.running ? String(state.connections) : '-'],
        ['tunnel', state.tunnel ?? '(quick)'],
        ['hostname', state.hostname ?? '-'],
        ['url', state.url ?? '-'],
        ['log', logFile(ctx, 'cloudflared')],
        ['next', state.running ? 'ocproxy tunnel url' : 'ocproxy tunnel start'],
      ],
      ctx.opts,
      { ...state, log: logFile(ctx, 'cloudflared') },
    );
    return;
  }

  if (sub === 'use' || sub === 'set') {
    const name = args[1];
    if (!name) fail('usage: ocproxy tunnel use NAME [--hostname URL]', ctx.opts);
    const positional = args[2]?.includes('.') ? args[2] : undefined;
    const hostname = typeof ctx.flags.hostname === 'string' ? ctx.flags.hostname : positional;
    const saved = await controlOrFail(ctx, () => useTunnel(ctx, name as string, hostname));
    show(
      sub === 'set' ? 'tunnel set' : 'tunnel use',
      [
        ['tunnel', saved.tunnel ?? name],
        ['hostname', saved.hostname ?? '-'],
        ['id', saved.id ?? '-'],
        ['next', saved.hostname ? 'ocproxy tunnel route' : 'ocproxy tunnel use NAME --hostname URL'],
      ],
      ctx.opts,
      { tunnel: saved.tunnel ?? name, hostname: saved.hostname ?? null, id: saved.id ?? null },
    );
    return;
  }

  if (sub === 'clear') {
    saveTunnelConfig(ctx, null);
    show(
      'tunnel clear',
      [
        ['selection', 'cleared'],
        ['mode', 'quick tunnels'],
        ['next', 'ocproxy tunnel start'],
      ],
      ctx.opts,
      { cleared: true, mode: 'quick' },
    );
    return;
  }

  if (sub === 'login') {
    // cloudflared exits 0 without doing anything when cert.pem exists, so a
    // stale cert could never be refreshed: move it aside, restore on failure.
    const cert = certPath(ctx);
    let backup: string | null = null;
    if (ctx.runtime.fs.statKind(cert) === 'file') {
      backup = `${cert}.bak`;
      if (ctx.runtime.fs.statKind(backup) === 'file') backup = `${cert}.bak.${Date.now()}`;
      ctx.runtime.fs.rename(cert, backup);
    }
    if (!ctx.opts.json) print('starting cloudflared login: pick your zone in the browser (Ctrl-C to abort)…', ctx.opts);
    const code = await ctx.runtime.process.runInherit('cloudflared', ['tunnel', 'login']);
    if (code !== 0) {
      if (backup) {
        try {
          ctx.runtime.fs.rename(backup, cert);
        } catch {
          /* best effort */
        }
      }
      const probe = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
      fail(formatCliFailure('cloudflared', probe) ?? `cloudflared tunnel login exited ${code}`, ctx.opts);
    }
    show(
      'tunnel login',
      [
        ['result', 'logged in'],
        ['backup', backup ?? '-'],
        ['next', 'ocproxy tunnel check'],
      ],
      ctx.opts,
      { result: 'logged in', backup },
    );
    return;
  }

  if (sub === 'list') {
    const result = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list']);
    if (result.exitCode !== 0) fail(formatCliFailure('cloudflared', result) ?? 'could not list tunnels', ctx.opts);
    const body = result.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(1)
      .map((line) => line.split(/\s+/));
    showTable(
      'tunnels',
      ['id', 'name', 'created'],
      body.map((parts) => [parts[0] ?? '-', parts[1] ?? '-', parts.slice(2).join(' ') || '-']),
      ctx.opts,
      {
        tunnels: body.map((parts) => ({
          id: parts[0] ?? null,
          name: parts[1] ?? null,
          created: parts.slice(2).join(' ') || null,
        })),
      },
      'no tunnels. create one with: ocproxy tunnel create NAME',
    );
    return;
  }

  if (sub === 'check') {
    const loggedIn = ctx.runtime.fs.statKind(certPath(ctx)) === 'file';
    const cfg = tunnelConfig(ctx);
    show(
      'tunnel check',
      [
        ['logged in', loggedIn ? 'yes' : 'no'],
        ['configured', cfg.tunnel ?? '(quick)'],
        ['hostname', cfg.hostname ?? '-'],
        ['next', loggedIn ? 'ocproxy tunnel list' : 'ocproxy tunnel login'],
      ],
      ctx.opts,
      { logged_in: loggedIn, tunnel: cfg.tunnel ?? null, hostname: cfg.hostname ?? null },
    );
    if (!loggedIn) fail('not logged in to Cloudflare', ctx.opts);
    return;
  }

  if (sub === 'create') {
    const name = args[1];
    if (!name) fail('usage: ocproxy tunnel create NAME [--use] [--hostname URL]', ctx.opts);
    const result = await ctx.runtime.process.run('cloudflared', ['tunnel', 'create', name as string]);
    if (result.exitCode !== 0) fail(result.stderr.trim() || 'create failed', ctx.opts);
    const created = result.stdout.trim();
    const id = created.match(/[0-9a-f-]{36}/i)?.[0] ?? null;
    const use = flag(ctx, 'use') || typeof ctx.flags.hostname === 'string';
    const saved = use
      ? await controlOrFail(ctx, () =>
          useTunnel(ctx, name as string, typeof ctx.flags.hostname === 'string' ? ctx.flags.hostname : undefined),
        )
      : null;
    show(
      'tunnel create',
      [
        ['name', name as string],
        ['id', id ?? '-'],
        ['selected', saved ? 'yes' : 'no'],
        ['hostname', saved?.hostname ?? '-'],
        ['next', saved ? 'ocproxy tunnel route' : `ocproxy tunnel use ${name} --hostname URL`],
      ],
      ctx.opts,
      { name, id, detail: created, selected: Boolean(saved), hostname: saved?.hostname ?? null },
    );
    return;
  }

  if (sub === 'dns' || sub === 'route') {
    const force = flag(ctx, 'force') || ctx.flags.f === true;
    const routed = await controlOrFail(ctx, () => routeTunnelDns(ctx, { force }));
    show(
      sub === 'dns' ? 'tunnel dns' : 'tunnel route',
      [
        ['hostname', routed.hostname],
        ['tunnel', routed.tunnel],
        ['routed', 'yes'],
        ['overwrote', routed.overwritten ? 'existing record' : 'no'],
      ],
      ctx.opts,
      { hostname: routed.hostname, tunnel: routed.tunnel, routed: true, overwritten: routed.overwritten },
    );
    return;
  }

  if (sub === 'start') {
    const port = Number(ctx.flags['proxy-port'] ?? proxyPortOf(ctx));
    const forceQuick = flag(ctx, 'quick');
    if (ctx.flags.fg ?? ctx.flags.foreground) {
      const mode = forceQuick || !tunnelConfig(ctx).tunnel ? 'quick' : 'named';
      const commandArgs = await controlOrFail(ctx, () => tunnelCommandArgs(ctx, mode, port));
      freshTunnelLog(ctx);
      await startService(ctx, 'cloudflared', {
        entryArgs: [],
        preferredPort: port,
        host: '127.0.0.1',
        foreground: true,
        mode,
        command: { exec: 'cloudflared', args: commandArgs },
        foregroundRun: async () => {
          await ctx.runtime.process.runInherit('cloudflared', commandArgs);
        },
      });
      return;
    }
    const result = await controlOrFail(ctx, () => ensureTunnel(ctx, { port, forceQuick }));
    show(
      'tunnel start',
      [
        ['mode', result.mode],
        ['state', result.started ? 'started' : 'already running'],
        ['pid', result.pid === null ? '-' : String(result.pid)],
        ['port', String(result.port)],
        ['url', result.url ?? 'not ready yet'],
        ['connected', result.connected ? 'yes' : 'not yet'],
        ...(result.started
          ? ([['ready in', `${Math.max(1, Math.round(result.elapsed_ms / 1000))}s`]] as Array<[string, string]>)
          : []),
        ['next', 'ocproxy tunnel status'],
      ],
      ctx.opts,
      result,
    );
    return;
  }

  if (sub === 'stop') {
    const before = tunnelState(ctx);
    const stopped = await stopTunnel(ctx);
    const sessions = await unexposeSessionsRow(ctx, 'cloudflared');
    const rows: Array<[string, string]> = [
      ['state', stopped ? 'stopped' : 'not running'],
      ['pid', stopped && before.pid ? String(before.pid) : '-'],
      ['mode', before.mode ?? '-'],
    ];
    if (sessions) rows.push(sessions);
    rows.push(['next', 'ocproxy tunnel start']);
    show('tunnel stop', rows, ctx.opts, {
      stopped,
      pid: stopped ? before.pid : null,
      mode: before.mode,
      sessions: sessions?.[1] ?? null,
    });
    return;
  }

  if (sub === 'url') {
    const state = tunnelState(ctx);
    const url = state.running ? state.url : null;
    show(
      'tunnel url',
      [
        ['url', url ?? 'none live'],
        ['mode', state.mode ?? '-'],
        ['next', url ? 'ocproxy pair rotate' : 'ocproxy tunnel start'],
      ],
      ctx.opts,
      { url, mode: state.mode },
    );
    return;
  }

  if (sub === 'rotate') {
    if (tunnelConfig(ctx).tunnel && !flag(ctx, 'quick')) {
      fail('named tunnels keep their hostname; rotate applies to quick tunnels (add --quick)', ctx.opts);
    }
    const port = Number(ctx.flags['proxy-port'] ?? proxyPortOf(ctx));
    const result = await controlOrFail(ctx, () =>
      ensureTunnel(ctx, { port, forceQuick: true, rotate: true, waitPublished: true }),
    );
    show(
      'tunnel rotate',
      [
        ['url', result.url ?? '-'],
        ['port', String(result.port)],
        ['ready in', `${Math.max(1, Math.round(result.elapsed_ms / 1000))}s`],
      ],
      ctx.opts,
      result,
    );
    return;
  }

  fail(`tunnel ${sub}: unknown subcommand`, ctx.opts);
}
