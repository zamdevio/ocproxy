import { fail, show, showTable } from '../output';
import { isRunning, readService } from '../services';
import { revokeAllDashboardSessions } from '../session-control';
import type { CliContext } from '../types';

interface SessionRow {
  id: string;
  created: number;
  seen: number;
  requests: number;
  label: string;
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
          signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) fail(`could not list dashboard sessions (HTTP ${res.status})`, ctx.opts);
        const body = (await res.json()) as { sessions?: SessionRow[]; max?: number };
        const rows = body.sessions ?? [];
        showTable(
          'sessions list',
          ['id', 'label', 'created', 'seen', 'requests'],
          rows.map((row) => [row.id, row.label || '-', when(row.created), when(row.seen), String(row.requests ?? 0)]),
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
      if (!target) fail('usage: ocproxy sessions revoke all | ocproxy sessions revoke <id>', ctx.opts);
      if (target === 'all') {
        await revokeAllDashboardSessions(ctx, 'sessions revoke');
        return;
      }
      const port = requireProxyPort(ctx);
      try {
        const res = await ctx.runtime.network.fetch(
          `http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(target)}`,
          {
            method: 'DELETE',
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
