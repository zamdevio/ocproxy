import type { Config } from '@ocproxy/core';

/**
 * Dashboard session policy: where a session was created, how long it lives,
 * and which sessions an unexpose should end. The session map itself lives in
 * the dashboard handler (`commands/ui.ts`).
 */

export type SessionSurface = 'local' | 'tailscale' | 'cloudflared' | 'outside' | 'unknown';

/** Revoke target: one surface, or every session that may be remote. */
export type RevokeScope = Exclude<SessionSurface, 'unknown' | 'local'> | 'remote';

export const REVOKE_SCOPES: RevokeScope[] = ['remote', 'cloudflared', 'tailscale', 'outside'];

export interface DashboardSession {
  csrf: string;
  created: number;
  seen: number;
  publicId: string;
  requests: number;
  label: string;
  /** Rows written before surfaces were recorded load as `unknown`. */
  surface: SessionSurface;
  host: string;
}

/** Sliding dashboard-session TTL when `ui.session_ttl_ms` is unset. */
export const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000;

export function isRemoteSurface(surface: SessionSurface): boolean {
  return surface === 'tailscale' || surface === 'cloudflared' || surface === 'outside';
}

/**
 * Sliding TTL and absolute cap for a surface. Remote sessions use
 * `ui.session_ttl_remote_ms` when set; the cap is `ui.session_max_age_ms`,
 * else 8× the sliding TTL (the historical behavior).
 */
export function sessionLifetime(config: Config, surface: SessionSurface): { slidingMs: number; maxAgeMs: number } {
  const base = config.ui?.session_ttl_ms ?? DEFAULT_TTL_MS;
  const slidingMs = isRemoteSurface(surface) ? (config.ui?.session_ttl_remote_ms ?? base) : base;
  return { slidingMs, maxAgeMs: config.ui?.session_max_age_ms ?? slidingMs * 8 };
}

export function sessionExpired(session: DashboardSession, now: number, config: Config): boolean {
  const { slidingMs, maxAgeMs } = sessionLifetime(config, session.surface);
  return now - session.seen > slidingMs || now - session.created > maxAgeMs;
}

/**
 * Whether a revoke for `scope` ends this session. `unknown` (legacy) rows may
 * have come from any surface, so every remote scope includes them; local
 * sessions are never matched.
 */
export function inRevokeScope(session: DashboardSession, scope: RevokeScope): boolean {
  if (session.surface === 'unknown') return true;
  if (scope === 'remote') return isRemoteSurface(session.surface);
  return session.surface === scope;
}

export function parseRevokeScope(value: unknown): RevokeScope | null {
  return typeof value === 'string' && (REVOKE_SCOPES as string[]).includes(value) ? (value as RevokeScope) : null;
}

/** Surface of a stored row, tolerating older files. */
export function storedSurface(value: unknown): SessionSurface {
  return value === 'local' || value === 'tailscale' || value === 'cloudflared' || value === 'outside'
    ? value
    : 'unknown';
}

/** Host pattern: an exact hostname, or `*.suffix` for any host under it. */
export function parseHostPattern(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const pattern = value.trim().toLowerCase();
  return /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(pattern) ? pattern : null;
}

export function onHost(session: Pick<DashboardSession, 'host'>, pattern: string): boolean {
  const host = session.host.toLowerCase();
  return pattern.startsWith('*.') ? host.endsWith(pattern.slice(1)) : host === pattern;
}

/** What `handleApi` may do with dashboard sessions (the map lives in the dashboard handler). */
export interface SessionHook {
  count(scope: RevokeScope): number;
  revoke(scope: RevokeScope): number;
  revokeHost(pattern: string): number;
}
