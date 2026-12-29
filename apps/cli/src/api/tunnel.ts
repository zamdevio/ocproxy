import { loadConfig } from '@ocproxy/core';
import { isRunning, readService } from '../service/services';
import {
  certPath,
  ensureTunnel,
  saveTunnelConfig,
  stopTunnel,
  tunnelChecks,
  tunnelConfig,
  tunnelState,
} from '../tunnel/control';
import { previewTunnelRoute, replacedTunnelHost, routeTunnelDns, useTunnel } from '../tunnel/hostname';
import type { CliContext } from '../types';
import { type ApiHooks, switchedSessions, unexposeSessions } from './hooks';
import { json, readBody } from './util';

/** `/api/tunnel*` handlers, sharing tunnel control with `ocproxy tunnel`. */
export async function handleTunnelApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  hooks: ApiHooks,
): Promise<Response | null> {
  const path = url.pathname;
  if (path === '/api/tunnel/checks' && req.method === 'GET') {
    try {
      return json(200, { checks: await tunnelChecks(ctx) });
    } catch (e) {
      return json(400, { error: String((e as Error).message) });
    }
  }

  if (path === '/api/tunnel') {
    if (req.method === 'GET') {
      let tunnels: Array<{ id: string | null; name: string | null }> = [];
      try {
        const listed = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
        if (listed.exitCode === 0) {
          tunnels = listed.stdout
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .slice(1)
            .map((line) => {
              const parts = line.split(/\s+/);
              return { id: parts[0] ?? null, name: parts[1] ?? null };
            });
        }
      } catch {
        tunnels = [];
      }
      const state = tunnelState(ctx);
      return json(200, {
        ...state,
        url: state.running ? state.url : null,
        logged_in: ctx.runtime.fs.statKind(certPath(ctx)) === 'file',
        tunnels,
      });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      const action = String(body.action ?? '');
      const revokeSessions = (scope: 'cloudflared', requested: unknown) =>
        unexposeSessions(ctx, hooks.sessions, scope, requested);
      try {
        switch (action) {
          case 'use':
          case 'set': {
            if (!body.name) return json(400, { error: 'name is required' });
            const selection = await useTunnel(
              ctx,
              String(body.name),
              body.hostname ? String(body.hostname) : undefined,
            );
            return json(200, {
              ok: true,
              cloudflared: selection.config,
              zone: selection.zone,
              sessions: switchedSessions(hooks.sessions, replacedTunnelHost(selection.previous, selection.config)),
            });
          }
          case 'clear': {
            const previous = tunnelConfig(ctx);
            saveTunnelConfig(ctx, null);
            return json(200, {
              ok: true,
              sessions: switchedSessions(hooks.sessions, replacedTunnelHost(previous, {})),
            });
          }
          case 'preview':
            return json(200, { ok: true, preview: await previewTunnelRoute(ctx) });
          case 'create': {
            if (!body.name) return json(400, { error: 'name is required' });
            const created = await ctx.runtime.process.run('cloudflared', ['tunnel', 'create', String(body.name)], {
              timeoutMs: 20_000,
            });
            if (created.exitCode !== 0) return json(400, { error: created.stderr.trim() || 'create failed' });
            return json(200, { ok: true, detail: created.stdout.trim() });
          }
          case 'dns':
          case 'route': {
            const routed = await routeTunnelDns(ctx, { force: body.force === true });
            return json(200, { ok: true, ...routed });
          }
          case 'start': {
            const started = await ensureTunnel(ctx, { forceQuick: body.quick === true });
            return json(200, { ok: true, ...started });
          }
          case 'rotate': {
            if (tunnelConfig(ctx).tunnel && body.quick !== true) {
              return json(400, { error: 'named tunnels keep their hostname; rotate applies to quick tunnels' });
            }
            const rotated = await ensureTunnel(ctx, { forceQuick: true, rotate: true });
            return json(200, { ok: true, ...rotated });
          }
          case 'stop': {
            const stopped = await stopTunnel(ctx);
            return json(200, { ok: true, stopped, sessions: revokeSessions('cloudflared', body.revoke_sessions) });
          }
          default:
            return json(400, {
              error: 'action must be use, set, clear, create, preview, route, start, rotate, or stop',
            });
        }
      } catch (e) {
        return json(400, { error: String((e as Error).message) });
      }
    }
    return json(405, { error: 'method not allowed' });
  }

  return null;
}
