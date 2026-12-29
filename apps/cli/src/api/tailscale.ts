import { loadConfig } from '@ocproxy/core';
import {
  ensureTailscaleServe,
  proxyBind,
  removeOcproxyServe,
  tailscaleOff,
  tailscaleOn,
  tailscaleState,
} from '../control/tailscale';
import { isRunning, readService } from '../service/services';
import type { CliContext } from '../types';
import { type ApiHooks, scheduleServiceRestart, unexposeSessions } from './hooks';
import { json, readBody } from './util';

/** `/api/tailscale` handlers, sharing tailscale control with `ocproxy tailscale`. */
export async function handleTailscaleApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  hooks: ApiHooks,
): Promise<Response | null> {
  const path = url.pathname;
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
