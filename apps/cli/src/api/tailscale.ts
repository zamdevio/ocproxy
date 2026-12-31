import { createConfigStore, loadConfig } from '@ocproxy/core';
import {
  ensureTailscaleServe,
  proxyBind,
  removeOcproxyServe,
  resetTailscaleServe,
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
        const action = String(body.action ?? '');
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
            const result = await resetTailscaleServe(ctx);
            return json(200, { ok: true, ...result });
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
          case 'widen':
          case 'narrow': {
            // Persist an explicit bind choice in config, then let the service
            // pick it up on restart. `widen` → 0.0.0.0, `narrow` → 127.0.0.1.
            const target: string = action === 'widen' ? '0.0.0.0' : '127.0.0.1';
            const store = createConfigStore(ctx.configFile, ctx.runtime);
            const previous = store.get('host');
            store.set('host', target);
            const record = readService(ctx, 'proxy');
            let restarted = false;
            if (isRunning(ctx, record) && record?.host !== target) {
              scheduleServiceRestart(ctx);
              restarted = true;
            }
            return json(200, {
              ok: true,
              action,
              host: target,
              previous: typeof previous === 'string' ? previous : null,
              restarted,
            });
          }
          default:
            return json(400, { error: 'action must be serve, serve-stop, reset, on, off, rebind, widen, or narrow' });
        }
      } catch (e) {
        return json(400, { error: String((e as Error).message) });
      }
    }
    return json(405, { error: 'method not allowed' });
  }

  return null;
}
