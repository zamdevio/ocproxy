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
import { currentTailnetIp, isTailnetAddress } from '../tailnet';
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
            const { login_url, state, refresh } = await tailscaleOn(ctx, { restart: false });
            const rebind = state.proxy.rebind_suggested && refresh.changed;
            if (rebind) scheduleServiceRestart(ctx);
            return json(200, {
              ok: true,
              login_url,
              serve: state.serve_url,
              refreshed_host: refresh.changed ? refresh.to : null,
              rebind: rebind ? 'scheduled' : 'none',
            });
          }
          case 'off': {
            const result = await tailscaleOff(ctx, { keepTailnet: body.keep_tailnet === true });
            const rebind = result.proxy.rebind_suggested && body.rebind !== false;
            const sessions = unexposeSessions(ctx, hooks.sessions, 'tailscale', body.revoke_sessions);
            if (rebind) scheduleServiceRestart(ctx);
            return json(200, { ok: true, ...result, rebind: rebind ? 'scheduled' : 'none', sessions });
          }
          case 'rebind': {
            const proxy = (await tailscaleState(ctx)).proxy;
            if (!proxy.rebind_suggested && !proxy.tailnet_stale) {
              return json(400, { error: `proxy is already on ${proxy.configured_host}` });
            }
            if (isTailnetAddress(proxy.configured_host)) {
              const current = await currentTailnetIp(ctx.runtime.process);
              if (!current) return json(400, { error: 'tailnet is not connected; cannot refresh the tailnet IP' });
              if (current !== proxy.configured_host) {
                createConfigStore(ctx.configFile, ctx.runtime).set('host', current);
              }
              scheduleServiceRestart(ctx);
              return json(200, { ok: true, rebind: 'scheduled', host: current });
            }
            scheduleServiceRestart(ctx);
            return json(200, { ok: true, rebind: 'scheduled', host: proxy.configured_host });
          }
          case 'widen':
          case 'narrow': {
            // Persist an explicit bind choice in config, then let the service
            // pick it up on restart. "widen" binds the current tailnet IP only
            // (loopback stays available as a companion listener); never 0.0.0.0.
            let target: string;
            if (action === 'widen') {
              const ip = await currentTailnetIp(ctx.runtime.process);
              if (!ip) return json(400, { error: 'tailscale is not available or has no IPv4 address' });
              target = ip;
            } else {
              target = '127.0.0.1';
            }
            const store = createConfigStore(ctx.configFile, ctx.runtime);
            const previous = store.get('host');
            const record = readService(ctx, 'proxy');
            store.set('host', target);
            const needsRestart = isRunning(ctx, record) && record?.host !== target;
            if (needsRestart) scheduleServiceRestart(ctx);
            return json(200, {
              ok: true,
              action,
              host: target,
              previous: typeof previous === 'string' ? previous : null,
              restarted: needsRestart,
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
