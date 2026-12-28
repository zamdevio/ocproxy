import { createConfigStore, hasAdminToken, loadConfig, mintAdminToken } from '@ocproxy/core';
import { autostartEnabled, disableAutostart, enableAutostart } from '../autostart';
import { type RevokeScope, parseHostPattern, parseRevokeScope } from '../dashboard-sessions';
import { quickTunnelUrl, readService } from '../services';
import {
  type SettingsPatch,
  getConfigKey,
  getCors,
  getSettings,
  setConfigKey,
  unsetConfigKey,
  updateCors,
  updateSettings,
} from '../settings-control';
import { tailscaleOn, tailscaleServeUrl } from '../tailscale-control';
import { tunnelState } from '../tunnel-control';
import type { CliContext } from '../types';
import { control, json, readBody } from './api-util';
import { isLocalControl } from './local-control';

/**
 * `/api/settings`, `/api/cors`, and the dashboard session revocation routes.
 * Settings and CORS write through `settings-control.ts`; session mutations use
 * the live `SessionHook` owned by the running service.
 */
export async function handleSettingsApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  mutate?: {
    trim(max: number): void;
    revokeAll(): void;
    revokeOne(publicId: string): boolean;
    revokeScope(scope: RevokeScope, current?: unknown): { revoked: number; signed_out: boolean };
    revokeHost(pattern: string, current?: unknown): { revoked: number; signed_out: boolean };
  },
): Promise<Response | null> {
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

  if (path === '/api/sessions/limit' && req.method === 'POST') {
    if (!mutate) return json(400, { error: 'session control unavailable' });
    const body = await readBody(req);
    const max = Number(body.max);
    if (!Number.isInteger(max) || max < 1 || max > 50) {
      return json(400, { error: 'max must be an integer from 1 to 50' });
    }
    return control(() => {
      updateSettings(ctx, { session_max: max });
      mutate.trim(max);
      return json(200, { ok: true, max });
    });
  }

  if (path === '/api/sessions/revoke-surface' && req.method === 'POST') {
    if (!mutate) return json(400, { error: 'session control unavailable' });
    const body = await readBody(req);
    const scope = parseRevokeScope(body.surface);
    if (!scope) return json(400, { error: 'surface must be remote, cloudflared, tailscale, or outside' });
    return json(200, { ok: true, ...mutate.revokeScope(scope) });
  }

  if (path === '/api/sessions/revoke-host' && req.method === 'POST') {
    if (!mutate) return json(400, { error: 'session control unavailable' });
    const body = await readBody(req);
    const pattern = parseHostPattern(body.host);
    if (!pattern) return json(400, { error: 'host must be a hostname or *.suffix' });
    return json(200, { ok: true, ...mutate.revokeHost(pattern) });
  }

  if (path.startsWith('/api/sessions/') && req.method === 'DELETE') {
    if (!mutate) return json(400, { error: 'session control unavailable' });
    const id = decodeURIComponent(path.slice('/api/sessions/'.length));
    if (id === 'revoke-all') {
      const revoked = mutate.revokeAll();
      return json(200, { ok: true, revoked });
    }
    return mutate.revokeOne(id) ? json(200, { ok: true }) : json(404, { error: 'session not found' });
  }

  return null;
}
