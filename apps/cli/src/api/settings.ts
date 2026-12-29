import { createConfigStore, hasAdminToken, loadConfig, mintAdminToken } from '@ocproxy/core';
import {
  type SettingsPatch,
  getConfigKey,
  getCors,
  getSettings,
  setConfigKey,
  unsetConfigKey,
  updateCors,
  updateSettings,
} from '../control/settings';
import { tailscaleOn, tailscaleServeUrl } from '../control/tailscale';
import { autostartEnabled, disableAutostart, enableAutostart } from '../service/autostart';
import { quickTunnelUrl, readService } from '../service/services';
import { tunnelState } from '../tunnel/control';
import type { CliContext } from '../types';
import { isLocalControl } from './local';
import { control, json, readBody } from './util';

/**
 * `/api/settings`, `/api/cors`, pairing, autostart, local-only login, and raw
 * config-key routes. Every config write goes through `settings-control.ts`.
 */
export async function handleSettingsApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  const path = url.pathname;

  const action = req.method === 'POST' || req.method === 'DELETE' ? await readBody(req) : {};
  if (req.method !== 'GET') {
    const hostLevel =
      path === '/api/service' ||
      path === '/api/service/autostart' ||
      path === '/api/tunnel/login' ||
      path === '/api/tailscale/login' ||
      (path.startsWith('/api/tunnel') &&
        !['serve', 'serve-start', 'serve-stop'].includes(String(action.action ?? ''))) ||
      (path.startsWith('/api/tailscale') &&
        !['serve', 'serve-start', 'serve-stop', 'reset'].includes(String(action.action ?? ''))) ||
      (path === '/api/config/key' &&
        /(?:^|\.)(?:token|token_hash|api_key|session|proxy_token|authorization|password)(?:\.|$)/i.test(
          String(action.key ?? url.searchParams.get('key') ?? ''),
        ));
    if (hostLevel && !isLocalControl(req)) {
      return json(403, { error: 'this control can only be run from this machine (127.0.0.1)' });
    }
  }

  if (path === '/api/pair/status' && req.method === 'GET') {
    const proxy = readService(ctx, 'proxy');
    const port = proxy?.port ?? 7410;
    const cfg = createConfigStore(ctx.configFile, ctx.runtime).read();
    const tunnel = tunnelState(ctx);
    return json(200, {
      configured: hasAdminToken(cfg),
      prefix: cfg.ui?.token_prefix ?? null,
      local: isLocalControl(req),
      url: `http://127.0.0.1:${port}`,
      tailscale: await tailscaleServeUrl(ctx.runtime.process),
      tunnel: tunnel.running ? tunnel.url : quickTunnelUrl(ctx),
      pairing_available: true,
    });
  }

  if (path === '/api/pair/mint' && req.method === 'POST') {
    return json(405, { error: 'pairing links can only be minted from this machine' });
  }

  if (path === '/api/pair/token' && req.method === 'POST') {
    if (!isLocalControl(req)) return json(403, { error: 'dashboard tokens can only be minted from this machine' });
    const body = await readBody(req);
    const provided = typeof body.token === 'string' && body.token ? body.token : null;
    const minted = mintAdminToken(ctx.runtime);
    const token = provided ?? minted.token;
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    store.update((draft) => {
      draft.ui = {
        ...draft.ui,
        token_hash: ctx.runtime.crypto.sha256(token),
        token_prefix: token.slice(0, 12),
        token_expires_at: undefined,
        token: undefined,
      };
    });
    const proxy = readService(ctx, 'proxy');
    const port = proxy?.port ?? 7410;
    return json(200, {
      ok: true,
      prefix: token.slice(0, 12),
      token: provided ? undefined : token,
      shown_once: !provided,
      url: `http://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`,
    });
  }

  if (path === '/api/config/validate' && req.method === 'GET') {
    return control(() => {
      loadConfig(ctx.configFile, ctx.runtime);
      return json(200, { ok: true, valid: true });
    });
  }

  if (path === '/api/config/key') {
    const key = String(action.key ?? url.searchParams.get('key') ?? '');
    if (!key) return json(400, { error: 'key is required' });
    if (req.method === 'GET') return control(() => json(200, getConfigKey(ctx, key)));
    if (req.method === 'POST') {
      return control(() => json(200, setConfigKey(ctx, key, action.value)));
    }
    if (req.method === 'DELETE') return control(() => json(200, unsetConfigKey(ctx, key)));
    return json(405, { error: 'method not allowed' });
  }

  if (path === '/api/service/autostart') {
    if (req.method === 'GET') return json(200, { enabled: autostartEnabled(ctx) });
    if (req.method === 'POST') {
      return control(async () => {
        if (action.enabled === false) {
          await disableAutostart(ctx);
        } else if (action.enabled === true) {
          await enableAutostart(ctx);
        }
        return json(200, { ok: true, enabled: autostartEnabled(ctx) });
      });
    }
    return json(405, { error: 'method not allowed' });
  }

  if (path === '/api/tunnel/login' && req.method === 'POST') {
    return control(async () => {
      const res = await ctx.runtime.process.run('cloudflared', ['tunnel', 'login'], { timeoutMs: 120_000 });
      return json(200, { ok: res.exitCode === 0, exitCode: res.exitCode, stdout: res.stdout, stderr: res.stderr });
    });
  }

  if (path === '/api/tailscale/login' && req.method === 'POST') {
    return control(async () => json(200, await tailscaleOn(ctx)));
  }

  if (path === '/api/settings') {
    if (req.method === 'GET') return json(200, getSettings(ctx));
    if (req.method === 'POST') {
      const body = (await readBody(req)) as SettingsPatch;
      return control(() => json(200, { ok: true, settings: updateSettings(ctx, body) }));
    }
    return json(405, { error: 'method not allowed' });
  }

  if (path === '/api/cors') {
    if (req.method === 'GET') return json(200, getCors(ctx));
    if (req.method === 'POST') {
      const body = await readBody(req);
      return control(() => json(200, updateCors(ctx, body)));
    }
    return json(405, { error: 'method not allowed' });
  }

  return null;
}
