import { parseHostPattern, parseRevokeScope } from '../auth/sessions';
import { revokeAllDashboardSessions, revokeHostSessions, revokeSessionsInScope } from '../control/session';
import { fail, show, showTable } from '../output';
import { localControlHeaders } from '../service/local-control';
import { isRunning, readService } from '../service/services';
import type { CliContext } from '../types';

interface SessionRow {
  id: string;
  created: number;
  seen: number;
  requests: number;
  label: string;
  surface?: string;
  host?: string;
  current?: boolean;
}

function when(ms: number): string {
  if (!ms) return '-';
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function requireProxyPort(ctx: CliContext): number {
  const record = readService(ctx, 'proxy');
  if (!isRunning(ctx, record)) fail('server is not running: run `ocproxy service start`', ctx.opts);
  return record.port;
}

export async function sessionsCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';

  switch (sub) {
    case 'list': {
      const port = requireProxyPort(ctx);
      try {
        const res = await ctx.runtime.network.fetch(`http://127.0.0.1:${port}/api/sessions`, {
          headers: localControlHeaders(ctx),
          signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) fail(`could not list dashboard sessions (HTTP ${res.status})`, ctx.opts);
        const body = (await res.json()) as { sessions?: SessionRow[]; max?: number };
        const rows = body.sessions ?? [];
        showTable(
          'sessions list',
          ['id', 'surface', 'host', 'label', 'created', 'seen', 'requests'],
          rows.map((row) => [
            row.id,
            row.surface ?? 'unknown',
            row.host || '-',
            row.label || '-',
            when(row.created),
            when(row.seen),
            String(row.requests ?? 0),
          ]),
          ctx.opts,
          { sessions: rows, max: body.max ?? null },
          'no dashboard sessions. pair a client with: ocproxy pair start',
        );
      } catch (e) {
        fail(`could not list dashboard sessions: ${String((e as Error).message)}`, ctx.opts);
      }
      return;
    }
    case 'revoke': {
      const target = args[1];
      if (!target)
        fail(
          'usage: ocproxy sessions revoke all | remote | cloudflared | tailscale | outside | host=<host> | <id>',
          ctx.opts,
        );
      if (target === 'all') {
        await revokeAllDashboardSessions(ctx, 'sessions revoke');
        return;
      }
      if (target.startsWith('host=')) {
        const pattern = target.slice('host='.length);
        if (!parseHostPattern(pattern)) fail('usage: ocproxy sessions revoke host=<hostname|*.suffix>', ctx.opts);
        try {
          const revoked = await revokeHostSessions(ctx, pattern);
          show(
            'sessions revoke',
            [
              ['host', pattern],
              ['revoked', String(revoked)],
            ],
            ctx.opts,
            { host: pattern, revoked },
          );
        } catch (e) {
          fail(`could not revoke host sessions: ${String((e as Error).message)}`, ctx.opts);
        }
        return;
      }
      const scope = parseRevokeScope(target);
      if (scope) {
        let revoked: number | null = null;
        try {
          revoked = await revokeSessionsInScope(ctx, scope);
        } catch (e) {
          fail(`could not revoke dashboard sessions: ${String((e as Error).message)}`, ctx.opts);
        }
        if (revoked === null) fail('server is not running: run `ocproxy service start`', ctx.opts);
        show(
          'sessions revoke',
          [
            ['scope', `${scope} (plus sessions from before surfaces were recorded)`],
            ['revoked', String(revoked)],
          ],
          ctx.opts,
          { scope, revoked },
        );
        return;
      }
      const port = requireProxyPort(ctx);
      try {
        const res = await ctx.runtime.network.fetch(
          `http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(target)}`,
          {
            method: 'DELETE',
            headers: localControlHeaders(ctx),
            signal: AbortSignal.timeout(3000),
          },
        );
        if (res.status === 404) fail(`session not found: ${target}`, ctx.opts);
        if (!res.ok) fail(`could not revoke session (HTTP ${res.status})`, ctx.opts);
        show(
          'sessions revoke',
          [
            ['id', target],
            ['revoked', 'yes'],
            ['port', String(port)],
          ],
          ctx.opts,
          { id: target, revoked: true, port },
        );
      } catch (e) {
        fail(`could not revoke session: ${String((e as Error).message)}`, ctx.opts);
      }
      return;
    }
    default:
      fail(`sessions ${sub}: unknown subcommand (list, revoke)`, ctx.opts);
  }
}
