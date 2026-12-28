import { loadConfig } from '@ocproxy/core';
import { type DashboardSession, type RevokeScope, inRevokeScope } from './dashboard-sessions';
import { fail, show } from './output';
import { isRunning, readService } from './services';
import type { CliContext } from './types';

/** Shared by `sessions revoke all` and `pair logout`. Loopback POST only. */
export async function revokeAllDashboardSessions(ctx: CliContext, title: string): Promise<void> {
  const record = readService(ctx, 'proxy');
  if (!isRunning(ctx, record)) {
    show(
      title,
      [
        ['revoked', '0'],
        ['service', 'stopped'],
        ['next', 'ocproxy service start'],
      ],
      ctx.opts,
      { revoked: 0, service: 'stopped', port: null },
    );
    return;
  }
  const port = record.port;
  try {
    const res = await ctx.runtime.network.fetch(`http://127.0.0.1:${port}/api/sessions/revoke-all`, {
      method: 'POST',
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
    headers: { 'content-type': 'application/json' },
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
