import { loadConfig } from '@ocproxy/core';
import { type DashboardSession, type RevokeScope, inRevokeScope, onHost } from '../auth/sessions';
import { fail, show } from '../output';
import { localControlHeaders } from '../service/local-control';
import { isRunning, readService } from '../service/services';
import type { CliContext } from '../types';

/** Shared by `sessions revoke all` and `pair logout`. Loopback POST only. */
export async function revokeAllDashboardSessions(ctx: CliContext, title: string): Promise<void> {
  const record = readService(ctx, 'proxy');
  if (!isRunning(ctx, record)) {
    let revoked = 0;
    const file = ctx.runtime.path.join(ctx.paths.state, 'sessions.json');
    if (ctx.runtime.fs.statKind(file) === 'file') {
      try {
        const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as { sessions?: unknown[] };
        revoked = Array.isArray(parsed.sessions) ? parsed.sessions.length : 0;
        ctx.runtime.fs.writeText(file, `${JSON.stringify({ ...parsed, sessions: [] })}\n`);
        ctx.runtime.fs.chmod(file, 0o600);
      } catch {
        /* leave a corrupt file for the next start to ignore */
      }
    }
    show(
      title,
      [
        ['revoked', String(revoked)],
        ['service', 'stopped'],
        ['next', 'ocproxy service start'],
      ],
      ctx.opts,
      { revoked, service: 'stopped', port: null },
    );
    return;
  }
  const port = record.port;
  try {
    const res = await ctx.runtime.network.fetch(`http://127.0.0.1:${port}/api/sessions/revoke-all`, {
      method: 'POST',
      headers: localControlHeaders(ctx),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) fail(`could not revoke dashboard sessions (HTTP ${res.status})`, ctx.opts);
    const body = (await res.json()) as { revoked?: number };
    show(
      title,
      [
        ['revoked', String(body.revoked ?? 0)],
        ['service', 'still running'],
        ['port', String(port)],
      ],
      ctx.opts,
      { revoked: body.revoked ?? 0, service: 'running', port },
    );
  } catch (e) {
    fail(`could not revoke dashboard sessions: ${String((e as Error).message)}`, ctx.opts);
  }
}

function proxyPort(ctx: CliContext): number | null {
  const record = readService(ctx, 'proxy');
  return isRunning(ctx, record) ? record.port : null;
}

/** Revoke sessions in a scope over the loopback control route; null when the service is down. */
export async function revokeSessionsInScope(ctx: CliContext, scope: RevokeScope): Promise<number | null> {
  const port = proxyPort(ctx);
  if (port === null) return null;
  const res = await ctx.runtime.network.fetch(`http://127.0.0.1:${port}/api/sessions/revoke-surface`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...localControlHeaders(ctx) },
    body: JSON.stringify({ surface: scope }),
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { revoked?: number }).revoked ?? 0;
}

/** Sessions a revoke for `scope` would end; null when the service is down or unreachable. */
export async function countSessionsInScope(ctx: CliContext, scope: RevokeScope): Promise<number | null> {
  const port = proxyPort(ctx);
  if (port === null) return null;
  try {
    const res = await ctx.runtime.network.fetch(`http://127.0.0.1:${port}/api/sessions`, {
      headers: localControlHeaders(ctx),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { sessions?: Array<Pick<DashboardSession, 'surface'>> };
    return (body.sessions ?? []).filter((row) =>
      inRevokeScope({ surface: row.surface ?? 'unknown' } as DashboardSession, scope),
    ).length;
  } catch {
    return null;
  }
}

/**
 * After a surface is unexposed: revoke its sessions when asked (flag or
 * `ui.revoke_on_unexpose`), else report how many remain. Returns a status row.
 */
export async function unexposeSessionsRow(ctx: CliContext, scope: RevokeScope): Promise<[string, string] | null> {
  const flag = ctx.flags['revoke-sessions'];
  const wanted =
    flag === true ||
    flag === 'true' ||
    (flag === undefined && loadConfig(ctx.configFile, ctx.runtime).ui?.revoke_on_unexpose === true);
  try {
    if (wanted) {
      const revoked = await revokeSessionsInScope(ctx, scope);
      return revoked === null ? null : ['sessions', `${revoked} revoked (${scope} and pre-surface sessions)`];
    }
    const count = await countSessionsInScope(ctx, scope);
    if (!count) return null;
    return [
      'sessions',
      `${count} may still be valid; end them with --revoke-sessions or ocproxy sessions revoke ${scope}`,
    ];
  } catch (e) {
    return ['sessions', `could not reach the service: ${String((e as Error).message)}`];
  }
}

/**
 * Revoke sessions created on `pattern` (hostname or `*.suffix`). The service
 * owns the session map, so it is asked over loopback; while it is stopped,
 * the stored rows are filtered so they cannot come back on the next start.
 */
export async function revokeHostSessions(ctx: CliContext, pattern: string): Promise<number> {
  const port = proxyPort(ctx);
  if (port !== null) {
    const res = await ctx.runtime.network.fetch(`http://127.0.0.1:${port}/api/sessions/revoke-host`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...localControlHeaders(ctx) },
      body: JSON.stringify({ host: pattern }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return ((await res.json()) as { revoked?: number }).revoked ?? 0;
  }
  const file = ctx.runtime.path.join(ctx.paths.state, 'sessions.json');
  if (ctx.runtime.fs.statKind(file) !== 'file') return 0;
  const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as { sessions?: Array<{ host?: unknown }> };
  const rows = parsed.sessions ?? [];
  const kept = rows.filter((row) => !onHost({ host: typeof row.host === 'string' ? row.host : '' }, pattern));
  if (kept.length === rows.length) return 0;
  ctx.runtime.fs.writeText(file, `${JSON.stringify({ ...parsed, sessions: kept })}\n`);
  ctx.runtime.fs.chmod(file, 0o600);
  return rows.length - kept.length;
}

/** Status row after a tunnel switch: sessions on the old tunnel's host are revoked. */
export async function tunnelSwitchSessionsRow(ctx: CliContext, host: string | null): Promise<[string, string] | null> {
  if (!host) return null;
  try {
    const revoked = await revokeHostSessions(ctx, host);
    return revoked ? ['sessions', `${revoked} revoked on ${host} (previous tunnel)`] : null;
  } catch (e) {
    return ['sessions', `could not revoke sessions on ${host}: ${String((e as Error).message)}`];
  }
}
