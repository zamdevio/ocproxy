import { loadConfig } from '@ocproxy/core';
import type { RevokeScope, SessionHook } from '../auth/sessions';
import { ControlError } from '../control';
import { launchArgs } from '../launch';
import { logFile } from '../service/services';
import type { CliContext } from '../types';

/** Shared dependencies passed from the dashboard handler to area API modules. */
export interface ApiHooks {
  reloadError?: string | null;
  lastGood?: unknown;
  sessions?: SessionHook;
  surface?: string;
}

/** Unexposing a surface ends its sessions when asked (or `ui.revoke_on_unexpose`). */
export function unexposeSessions(
  ctx: CliContext,
  hook: SessionHook | undefined,
  scope: RevokeScope,
  requested: unknown,
): { revoked: number; still_valid: number } | null {
  if (!hook) return null;
  let revokeOnUnexpose = false;
  try {
    revokeOnUnexpose = loadConfig(ctx.configFile, ctx.runtime).ui?.revoke_on_unexpose === true;
  } catch {
    /* broken config: keep sessions until the surface is explicitly revoked */
  }
  const revoke = requested === true || (requested === undefined && revokeOnUnexpose);
  return revoke ? { revoked: hook.revoke(scope), still_valid: 0 } : { revoked: 0, still_valid: hook.count(scope) };
}

/** Switching tunnels ends the sessions created on the previous tunnel's host. */
export function switchedSessions(
  hook: SessionHook | undefined,
  host: string | null,
): { revoked: number; host: string } | null {
  return host && hook ? { revoked: hook.revokeHost(host), host } : null;
}

/** Restart this service on config.host from a detached child after the response. */
export function scheduleServiceRestart(ctx: CliContext): void {
  const entry = ctx.runtime.system.argv[1] ?? 'ocproxy';
  setTimeout(() => {
    ctx.runtime.process.spawnDetached(
      ctx.runtime.system.execPath,
      launchArgs(entry, ['--config', ctx.configFile, 'service', 'restart']),
      {
        cwd: ctx.runtime.system.cwd(),
        logFile: logFile(ctx, 'proxy'),
      },
    );
  }, 500);
}

/** Resolve the advertised worker URL from the request, an explicit override, or the service port. */
export function advertisedWorkerUrl(ctx: CliContext, req: Request, override?: string, configuredPort?: number): string {
  if (override?.trim()) return override.trim().replace(/\/$/, '');
  const proto = req.headers.get('x-forwarded-proto') || 'http';
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (host) return `${proto}://${host}`.replace(/\/$/, '');
  const port = configuredPort ?? 7410;
  return `http://127.0.0.1:${port}`;
}

export function controlErrorResponse(e: unknown): Response | null {
  if (!(e instanceof ControlError)) return null;
  return new Response(JSON.stringify({ error: e.message }), {
    status: e.message.endsWith('not found') ? 404 : 400,
    headers: { 'content-type': 'application/json' },
  });
}
