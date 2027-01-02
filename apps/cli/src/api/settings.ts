import { createConfigStore, hasAdminToken, loadConfig } from '@ocproxy/core';
import { clearDashboardToken, setDashboardToken } from '../control/pair';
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
import { isRunning, liveTunnelUrl, readService } from '../service/services';
import { tunnelState } from '../tunnel/control';
import type { CliContext } from '../types';
import { capabilityDeniedResponse, requireCapability, surfaceCapability } from './access';
import { isLocalControl } from './local';
import { control, json, readBody } from './util';

const OWNED_PATHS = new Set([
  '/api/pair/status',
  '/api/pair/mint',
  '/api/pair/token',
  '/api/config/validate',
  '/api/config/key',
  '/api/service/autostart',
  '/api/tunnel/login',
  '/api/tailscale/login',
  '/api/settings',
  '/api/cors',
]);

function ownsSettingsRoute(path: string): boolean {
  return OWNED_PATHS.has(path);
}

/** Tunnel and Tailscale host-level checks need the `action` field without consuming the body. */
function needsActionPeek(path: string): boolean {
  return (
    (path.startsWith('/api/tunnel') && path !== '/api/tunnel/login') ||
    (path.startsWith('/api/tailscale') && path !== '/api/tailscale/login')
  );
}

async function peekBody(req: Request): Promise<Record<string, unknown>> {
  try {
    return await readBody(req.clone());
  } catch {
    return {};
  }
}

/**
 * `/api/settings`, `/api/cors`, pairing, autostart, local-only login, and raw
 * config-key routes. Every config write goes through `settings-control.ts`.
 * Bodies are read only for routes this module owns; other POSTs stay unread
 * so later handlers still see them.
 */
export async function handleSettingsApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  hooks: { revokeAllSessions?: () => number } = {},
): Promise<Response | null> {
  const path = url.pathname;
  const owned = ownsSettingsRoute(path);
  const mutating = req.method === 'POST' || req.method === 'DELETE';

  let action: Record<string, unknown> = {};
  if (mutating && owned) action = await readBody(req);
  else if (req.method !== 'GET' && needsActionPeek(path)) action = await peekBody(req);

  const configKey = String(action.key ?? url.searchParams.get('key') ?? '');
  const retentionWrite =
    path === '/api/config/key' &&
    req.method !== 'GET' &&
    (configKey === 'storage.retention' || configKey.startsWith('storage.retention.'));
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  const onboardingOpen = cfg.ui?.onboarded === false;

  if (req.method !== 'GET') {
    const exposureOk = isLocalControl(req) || surfaceCapability(req, cfg, 'manage-exposure');
    const tunnelOrTailscale =
      (path.startsWith('/api/tunnel') && path !== '/api/tunnel/login') ||
      (path.startsWith('/api/tailscale') && path !== '/api/tailscale/login');
    const serveAction = ['serve', 'serve-start', 'serve-stop', 'reset'].includes(String(action.action ?? ''));
    if (tunnelOrTailscale && !serveAction && !exposureOk) {
      return capabilityDeniedResponse('manage-exposure', req);
    }
    const hostLevel =
      path === '/api/service' ||
      path === '/api/service/autostart' ||
      path === '/api/tunnel/login' ||
      path === '/api/tailscale/login' ||
      (path === '/api/config/key' && !retentionWrite);
    if (hostLevel && !isLocalControl(req)) {
      return json(403, { error: 'this control can only be run from this machine (127.0.0.1)' });
    }
  }

  if (!owned) return null;

  if (req.method !== 'GET') {
    const capability =
      path === '/api/settings' || path === '/api/cors'
        ? 'manage-settings'
        : path === '/api/pair/token'
          ? 'manage-tokens'
          : null;
    // First-run onboarding must be completable from the remote surface the
    // user just paired from; limit the bootstrap exception to exposure and
    // the onboarded flag, and only while ui.onboarded is still false.
    const onboardingKeys = new Set(['expose', 'expose_tailscale', 'expose_cloudflared', 'access', 'onboarded']);
    const onboardingWrite =
      onboardingOpen &&
      path === '/api/settings' &&
      Object.keys(action).length > 0 &&
      Object.keys(action).every((key) => onboardingKeys.has(key));
    if (capability && !isLocalControl(req) && !onboardingWrite) {
      const denied = requireCapability(req, loadConfig(ctx.configFile, ctx.runtime), capability);
      if (denied) return denied;
    }
  }

  if (path === '/api/pair/status' && req.method === 'GET') {
    const proxy = readService(ctx, 'proxy');
    const cfg = createConfigStore(ctx.configFile, ctx.runtime).read();
    const port = isRunning(ctx, proxy) ? proxy.port : (cfg.port ?? 7410);
    const tunnel = tunnelState(ctx);
    const tunnelUrl = tunnel.running ? tunnel.url : liveTunnelUrl(ctx);
    return json(200, {
      configured: hasAdminToken(cfg),
      prefix: cfg.ui?.token_prefix ?? null,
      local: isLocalControl(req),
      url: `http://127.0.0.1:${port}`,
      tailscale: await tailscaleServeUrl(ctx.runtime.process),
      tunnel: tunnelUrl,
      expose: cfg.ui?.expose !== false,
      expose_tailscale: cfg.ui?.expose_tailscale !== false,
      expose_cloudflared: cfg.ui?.expose_cloudflared !== false,
      pairing_available: true,
    });
  }

  if (path === '/api/pair/mint' && req.method === 'POST') {
    return json(405, { error: 'pairing links can only be minted from this machine' });
  }

  if (path === '/api/pair/token' && (req.method === 'POST' || req.method === 'DELETE')) {
    const revokeAfter = (sessionsRevoked: boolean): number =>
      sessionsRevoked ? (hooks.revokeAllSessions?.() ?? 0) : 0;
    if (req.method === 'DELETE' || action.clear === true) {
      return control(() =>
        json(200, {
          ok: true,
          ...clearDashboardToken(ctx),
          sessions_revoked: revokeAfter(action.revoke_sessions === true),
        }),
      );
    }
    return control(() => {
      const minted = setDashboardToken(ctx, typeof action.token === 'string' ? action.token : null);
      const sessionsRevoked = revokeAfter(action.revoke_sessions === true);
      const proxy = readService(ctx, 'proxy');
      const port = proxy?.port ?? 7410;
      return json(200, {
        ok: true,
        ...minted,
        sessions_revoked: sessionsRevoked,
        url: minted.token ? `http://127.0.0.1:${port}/?token=${encodeURIComponent(minted.token)}` : undefined,
      });
    });
  }

  if (path === '/api/config/validate' && req.method === 'GET') {
    return control(() => {
      loadConfig(ctx.configFile, ctx.runtime);
      return json(200, { ok: true, valid: true });
    });
  }

  if (path === '/api/config/key') {
    const key = configKey;
    if (!key) return json(400, { error: 'key is required' });
    if (!isLocalControl(req) && !retentionWrite) {
      return json(403, { error: 'raw config keys are local-only' });
    }
    if (!isLocalControl(req)) {
      const onboardingRetention = onboardingOpen && retentionWrite;
      if (!onboardingRetention) {
        const denied = requireCapability(req, cfg, 'manage-data');
        if (denied) return denied;
      }
    }
    if (req.method === 'GET') {
      return control(() => json(200, getConfigKey(ctx, key, { redact: url.searchParams.get('reveal') !== '1' })));
    }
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
      return control(() => json(200, { ok: true, settings: updateSettings(ctx, action as SettingsPatch) }));
    }
    return json(405, { error: 'method not allowed' });
  }

  if (path === '/api/cors') {
    if (req.method === 'GET') return json(200, getCors(ctx));
    if (req.method === 'POST') {
      return control(() => json(200, updateCors(ctx, action)));
    }
    return json(405, { error: 'method not allowed' });
  }

  return json(405, { error: 'method not allowed' });
}
