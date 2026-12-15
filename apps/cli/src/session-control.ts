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
