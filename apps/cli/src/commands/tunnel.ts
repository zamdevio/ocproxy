import { formatCliFailure } from '@ocproxy/core';
import { controlOrFail } from '../control';
import { tunnelSwitchSessionsRow, unexposeSessionsRow } from '../control/session';
import { fail, print, show, showTable } from '../output';
import { logFile, startService } from '../service/services';
import {
  certPath,
  createNamedTunnel,
  ensureTunnel,
  freshTunnelLog,
  listNamedTunnels,
  proxyPortOf,
  saveTunnelConfig,
  stopTunnel,
  tunnelCommandArgs,
  tunnelConfig,
  tunnelState,
} from '../tunnel/control';
import {
  type RoutePreview,
  type TunnelSelection,
  previewTunnelRoute,
  replacedTunnelHost,
  routeTunnelDns,
  useTunnel,
} from '../tunnel/hostname';
import type { CliContext } from '../types';

function flag(ctx: CliContext, name: string): boolean {
  return ctx.flags[name] === true || ctx.flags[name] === 'true';
}

/** Zone verdict and previous-tunnel session revoke after a selection. */
async function selectionRows(
  ctx: CliContext,
  selection: TunnelSelection,
): Promise<{ rows: Array<[string, string]>; sessions: string | null }> {
  const rows: Array<[string, string]> = [];
  if (selection.zone) rows.push(['zone', selection.zone.detail]);
  const sessions = await tunnelSwitchSessionsRow(ctx, replacedTunnelHost(selection.previous, selection.config));
  if (sessions) rows.push(sessions);
  return { rows, sessions: sessions?.[1] ?? null };
}

function previewRows(preview: RoutePreview): Array<[string, string]> {
  return [
    ['hostname', preview.hostname],
    ['tunnel', preview.tunnel],
    ['target', preview.target ?? 'tunnel id unknown'],
    ['zone', preview.zone ?? '-'],
    [
      'existing',
      preview.existing.length
        ? preview.existing
            .map((record) => `${record.type} ${record.content}${record.proxied ? ' (proxied)' : ''}`)
            .join(', ')
        : preview.in_zone === null
          ? 'not checked'
          : 'none',
    ],
    ['action', preview.action],
    ['detail', preview.detail],
  ];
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
    const selection = await controlOrFail(ctx, () => useTunnel(ctx, name as string, hostname));
    const saved = selection.config;
    const extra = await selectionRows(ctx, selection);
    show(
      sub === 'set' ? 'tunnel set' : 'tunnel use',
      [
        ['tunnel', saved.tunnel ?? name],
        ['hostname', saved.hostname ?? '-'],
        ['id', saved.id ?? '-'],
        ...extra.rows,
        ['next', saved.hostname ? 'ocproxy tunnel route --dry-run' : 'ocproxy tunnel use NAME --hostname URL'],
      ],
      ctx.opts,
      {
        tunnel: saved.tunnel ?? name,
        hostname: saved.hostname ?? null,
        id: saved.id ?? null,
        zone: selection.zone,
        sessions: extra.sessions,
      },
    );
    return;
  }

  if (sub === 'clear') {
    const previous = await controlOrFail(ctx, () => tunnelConfig(ctx));
    saveTunnelConfig(ctx, null);
    const sessions = await tunnelSwitchSessionsRow(ctx, replacedTunnelHost(previous, {}));
    show(
      'tunnel clear',
      [
        ['selection', 'cleared'],
        ['mode', 'quick tunnels'],
        ...(sessions ? [sessions] : []),
        ['next', 'ocproxy tunnel start'],
      ],
      ctx.opts,
      { cleared: true, mode: 'quick', sessions: sessions?.[1] ?? null },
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
        fail(formatCliFailure('cloudflared', probe) ?? `cloudflared tunnel login exited ${code}`, ctx.opts);
      }
      fail('cloudflared login did not create a new cert.pem', ctx.opts);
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
    const tunnels = await controlOrFail(ctx, () => listNamedTunnels(ctx));
    showTable(
      'tunnels',
      ['id', 'name', 'created'],
      tunnels.map((row) => [row.id ?? '-', row.name ?? '-', row.created ?? '-']),
      ctx.opts,
      { tunnels },
      'no tunnels. create one with: ocproxy tunnel create NAME',
    );
    return;
  }

  if (sub === 'check') {
    const loggedIn = ctx.runtime.fs.statKind(certPath(ctx)) === 'file';
    const cfg = tunnelConfig(ctx);
    const rows: Array<[string, string]> = [
      ['logged in', loggedIn ? 'yes' : 'no'],
      ['configured', cfg.tunnel ?? '(quick)'],
      ['hostname', cfg.hostname ?? '-'],
      ['next', loggedIn ? 'ocproxy tunnel list' : 'ocproxy tunnel login'],
    ];
    if (ctx.opts.json) {
      if (!loggedIn) fail('not logged in to Cloudflare', ctx.opts);
      show('tunnel check', rows, ctx.opts, {
        logged_in: loggedIn,
        tunnel: cfg.tunnel ?? null,
        hostname: cfg.hostname ?? null,
      });
      return;
    }
    show('tunnel check', rows, ctx.opts);
    if (!loggedIn) fail('not logged in to Cloudflare', ctx.opts);
    return;
  }

  if (sub === 'create') {
    const name = args[1];
    if (!name) fail('usage: ocproxy tunnel create NAME [--use] [--hostname URL]', ctx.opts);
    const createdTunnel = await controlOrFail(ctx, () => createNamedTunnel(ctx, name as string));
    const created = createdTunnel.detail;
    const id = createdTunnel.id;
    const use = flag(ctx, 'use') || typeof ctx.flags.hostname === 'string';
    const selection = use
      ? await controlOrFail(ctx, () =>
          useTunnel(ctx, name as string, typeof ctx.flags.hostname === 'string' ? ctx.flags.hostname : undefined),
        )
      : null;
    const saved = selection?.config ?? null;
    const extra = selection ? await selectionRows(ctx, selection) : { rows: [], sessions: null };
    show(
      'tunnel create',
      [
        ['name', name as string],
        ['id', id ?? '-'],
        ['selected', saved ? 'yes' : 'no'],
        ['hostname', saved?.hostname ?? '-'],
        ...extra.rows,
        ['next', saved ? 'ocproxy tunnel route --dry-run' : `ocproxy tunnel use ${name} --hostname URL`],
      ],
      ctx.opts,
      {
        name,
        id,
        detail: created,
        selected: Boolean(saved),
        hostname: saved?.hostname ?? null,
        zone: selection?.zone ?? null,
        sessions: extra.sessions,
      },
    );
    return;
  }

  if (sub === 'dns' || sub === 'route') {
    const title = sub === 'dns' ? 'tunnel dns' : 'tunnel route';
    if (flag(ctx, 'dry-run')) {
      const preview = await controlOrFail(ctx, () => previewTunnelRoute(ctx));
      const next =
        preview.action === 'overwrite'
          ? `ocproxy ${title} --force`
          : preview.action === 'create' || preview.action === 'unknown'
            ? `ocproxy ${title}`
            : preview.action === 'blocked'
              ? 'ocproxy tunnel use NAME --hostname URL'
              : 'ocproxy tunnel start';
      show(`${title} (dry run)`, [...previewRows(preview), ['next', next]], ctx.opts, { dry_run: true, ...preview });
      return;
    }
    const force = flag(ctx, 'force') || ctx.flags.f === true;
    const routed = await controlOrFail(ctx, () => routeTunnelDns(ctx, { force }));
    show(
      title,
      [
        ['hostname', routed.hostname],
        ['tunnel', routed.tunnel],
        ['routed', routed.unchanged ? 'already in place' : 'yes'],
        ['overwrote', routed.overwritten ? 'existing record' : 'no'],
        ['zone', routed.preview.zone ?? 'not checked'],
      ],
      ctx.opts,
      {
        hostname: routed.hostname,
        tunnel: routed.tunnel,
        routed: true,
        unchanged: routed.unchanged,
        overwritten: routed.overwritten,
        preview: routed.preview,
      },
    );
    return;
  }

  if (sub === 'start') {
    const port = Number(ctx.flags['proxy-port'] ?? proxyPortOf(ctx));
    const forceQuick = flag(ctx, 'quick');
    if (ctx.flags.fg) {
      const mode = forceQuick || !tunnelConfig(ctx).tunnel ? 'quick' : 'named';
      const commandArgs = await controlOrFail(ctx, () => tunnelCommandArgs(ctx, mode, port));
      freshTunnelLog(ctx);
      await startService(ctx, 'cloudflared', {
        entryArgs: [],
        preferredPort: port,
        host: '127.0.0.1',
        foreground: true,
        skipPortClaim: true,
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
