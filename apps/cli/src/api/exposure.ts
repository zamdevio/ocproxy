import { cloudflaredAvailable, createConfigStore, loadConfig, tailscaleIp } from '@ocproxy/core';
import {
  ensureTailscaleServe,
  proxyBind,
  removeOcproxyServe,
  tailscaleOff,
  tailscaleOn,
  tailscaleState,
} from '../control/tailscale';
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
import { type ApiHooks, scheduleServiceRestart, switchedSessions, unexposeSessions } from './hooks';
import { json, readBody } from './util';

/**
 * `/api/expose`, `/api/tunnel*`, and `/api/tailscale`: every write calls the
 * same tunnel/tailscale control functions as the CLI. Session side effects
 * stay in the live `SessionHook` owned by the running service.
 */
export async function handleExposureApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  hooks: ApiHooks,
): Promise<Response | null> {
  const path = url.pathname;

  if (path === '/api/expose') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (req.method === 'GET') {
      const mode = store.read().expose?.mode ?? 'local';
      const tailscale = await tailscaleIp(ctx.runtime.process);
      const cloudflared = await cloudflaredAvailable(ctx.runtime.process);
      const state = tunnelState(ctx);
      return json(200, {
        mode,
        tailscale,
        cloudflared,
        tunnel: { running: state.running, url: state.running ? state.url : null, mode: state.mode },
      });
    }
    if (req.method === 'POST') {
      return json(200, { ok: true, note: 'reachability is chosen by pair --remote, tunnel, and tailscale' });
    }
    return json(405, { error: 'method not allowed' });
  }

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

  if (path === '/api/tailscale') {
    if (req.method === 'GET') {
      const state = await tailscaleState(ctx);
      return json(200, {
        ...state,
        host: state.device,
        serve: state.serve_url,
        serve_handlers: state.serve,
      });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      try {
        switch (body.action) {
          case 'serve':
          case 'serve-start': {
            const proxy = readService(ctx, 'proxy');
            const port =
              (isRunning(ctx, proxy) ? proxy?.port : undefined) ?? loadConfig(ctx.configFile, ctx.runtime).port;
            const started = await ensureTailscaleServe(ctx, port);
            if (!started.url) return json(400, { error: started.detail ?? 'serve URL is not ready yet' });
            return json(200, { ok: true, url: started.url });
          }
          case 'serve-stop': {
            const result = await removeOcproxyServe(ctx);
            if (result.error && result.removed.length === 0) return json(400, { error: result.error });
            return json(200, { ok: true, ...result });
          }
          case 'reset': {
            const result = await ctx.runtime.process.run('tailscale', ['serve', 'reset'], { timeoutMs: 8000 });
            if (result.exitCode !== 0) return json(400, { error: result.stderr.trim() || 'serve reset failed' });
            return json(200, { ok: true, scope: 'all' });
          }
          case 'on': {
            const { login_url, state } = await tailscaleOn(ctx);
            return json(200, { ok: true, login_url, serve: state.serve_url });
          }
          case 'off': {
            const result = await tailscaleOff(ctx, { keepTailnet: body.keep_tailnet === true });
            const rebind = result.proxy.rebind_suggested && body.rebind !== false;
            const sessions = unexposeSessions(ctx, hooks.sessions, 'tailscale', body.revoke_sessions);
            if (rebind) scheduleServiceRestart(ctx);
            return json(200, { ok: true, ...result, rebind: rebind ? 'scheduled' : 'none', sessions });
          }
          case 'rebind': {
            const proxy = proxyBind(ctx);
            if (!proxy.rebind_suggested) return json(400, { error: `proxy is already on ${proxy.configured_host}` });
            scheduleServiceRestart(ctx);
            return json(200, { ok: true, rebind: 'scheduled', host: proxy.configured_host });
          }
          default:
            return json(400, { error: 'action must be serve, serve-stop, reset, on, off, or rebind' });
        }
      } catch (e) {
        return json(400, { error: String((e as Error).message) });
      }
    }
    return json(405, { error: 'method not allowed' });
  }

  return null;
}
