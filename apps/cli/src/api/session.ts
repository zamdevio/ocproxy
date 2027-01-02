import { createConfigStore } from '@ocproxy/core';
import {
  type DashboardSession,
  type RevokeScope,
  inRevokeScope,
  onHost,
  parseHostPattern,
  parseRevokeScope,
} from '../auth/sessions';
import type { CliContext } from '../types';
import { isLocalControl } from './local';
import { json, readBody } from './util';

export interface SessionApiStore {
  entries(): IterableIterator<[string, DashboardSession]>;
  max(): number;
  active(): { id: string; session: DashboardSession } | null;
  persist(): void;
  trim(max: number, keepId?: string): void;
  revokeWhere(match: (session: DashboardSession) => boolean): number;
  revokeScope(scope: RevokeScope): number;
  revokeHost(pattern: string): number;
}

/**
 * Dashboard session API routes over the live in-memory session map owned by
 * the running service. One route table for list, limit, surface/host/other
 * revocation, and per-session delete.
 */
export async function handleSessionApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  store: SessionApiStore,
): Promise<Response | null> {
  const path = url.pathname;
  const active = store.active();

  if (path === '/api/sessions' && req.method === 'GET') {
    const list = [...store.entries()].map(([id, session]) => ({
      id: session.publicId,
      created: session.created,
      seen: session.seen,
      requests: session.requests,
      label: session.label,
      surface: session.surface,
      host: session.host,
      current: active ? id === active.id : false,
    }));
    return new Response(JSON.stringify({ sessions: list, max: store.max(), presets: [3, 5, 10, 20] }), {
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  }

  if (path === '/api/sessions/limit' && req.method === 'POST') {
    if (!active) return json(401, { error: 'unauthorized' });
    const body = await readBody(req);
    const max = Number(body.max);
    if (!Number.isInteger(max) || max < 1 || max > 50) {
      return json(400, { error: 'max must be an integer from 1 to 50' });
    }
    const save = createConfigStore(ctx.configFile, ctx.runtime);
    save.update((draft) => {
      draft.ui = { ...(draft.ui ?? {}), session_max: max };
    });
    store.trim(max, active.id);
    store.persist();
    return json(200, { ok: true, max });
  }

  if (path === '/api/sessions/revoke-surface' && req.method === 'POST') {
    const body = await readBody(req);
    const scope = parseRevokeScope(body.surface);
    if (!scope) return json(400, { error: 'surface must be remote, cloudflared, tailscale, or outside' });
    const signedOut = active ? inRevokeScope(active.session, scope) : false;
    return json(200, { ok: true, revoked: store.revokeScope(scope), scope, signed_out: signedOut });
  }

  if (path === '/api/sessions/revoke-host' && req.method === 'POST') {
    const body = await readBody(req);
    const pattern = parseHostPattern(body.host);
    if (!pattern) return json(400, { error: 'host must be a hostname or *.suffix' });
    const signedOut = active ? onHost(active.session, pattern) : false;
    return json(200, { ok: true, revoked: store.revokeHost(pattern), host: pattern, signed_out: signedOut });
  }

  if (path === '/api/sessions/revoke-others' && req.method === 'POST') {
    if (!active) return json(401, { error: 'unauthorized' });
    store.revokeWhere((session) => session.publicId !== active.session.publicId);
    store.persist();
    return json(200, { ok: true });
  }

  if (path.startsWith('/api/sessions/') && req.method === 'DELETE') {
    const publicId = decodeURIComponent(path.slice('/api/sessions/'.length));
    if (publicId === 'revoke-all') {
      if (!isLocalControl(req)) return json(403, { error: 'sessions can only be revoked from this machine' });
      store.revokeWhere(() => true);
      store.persist();
      return json(200, { ok: true });
    }
    const revoked = store.revokeWhere((session) => session.publicId === publicId);
    if (!revoked) return json(404, { error: 'session not found' });
    store.persist();
    return json(200, { ok: true });
  }

  return null;
}
