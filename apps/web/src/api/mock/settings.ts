import { MISS } from './miss';
import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockSettings<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/pair/status' && method === 'GET') {
    return {
      configured: true,
      prefix: 'ocproxy-adm',
      local: true,
      url: 'http://127.0.0.1:7410',
      tailscale: null,
      tunnel: null,
      expose: (mockDb.config as any).ui?.expose !== false,
      expose_tailscale: (mockDb.config as any).ui?.expose_tailscale !== false,
      expose_cloudflared: (mockDb.config as any).ui?.expose_cloudflared !== false,
      pairing_available: true,
    } as unknown as T;
  }
  if (path === '/api/pair/mint' && method === 'POST') {
    return { nonce: 'mock-nonce', expires_at: new Date(Date.now() + 300_000).toISOString() } as unknown as T;
  }
  if (path === '/api/pair/token' && method === 'POST') {
    return {
      ok: true,
      prefix: body.token ? null : 'ocproxy-adm',
      token: body.token || 'mock-admin-token',
      shown_once: !body.token,
      sessions_revoked: body.revoke_sessions ? 1 : 0,
    } as unknown as T;
  }
  if (path === '/api/pair/token' && method === 'DELETE') {
    return { ok: true, configured: false, prefix: null } as unknown as T;
  }
  if (path === '/api/config/validate' && method === 'GET') {
    return { ok: true, valid: true } as unknown as T;
  }
  if (path === '/api/config/key') {
    const key = String(body.key ?? new URL(`http://localhost${path}`).searchParams.get('key') ?? '');
    const parts = key.split('.');
    let cur: any = mockDb.config;
    for (const part of parts) cur = cur?.[part];
    if (method === 'GET') return { key, value: cur ?? null } as unknown as T;
    if (method === 'POST') {
      let target: any = mockDb.config;
      for (const part of parts.slice(0, -1)) target = target[part] ??= {};
      target[parts[parts.length - 1]] = body.value;
      return { key, value: body.value } as unknown as T;
    }
    if (method === 'DELETE') {
      let target: any = mockDb.config;
      for (const part of parts.slice(0, -1)) target = target?.[part];
      if (target) delete target[parts[parts.length - 1]];
      return { key, present: cur !== undefined } as unknown as T;
    }
  }
  if (path === '/api/service/autostart' && method === 'GET') {
    return { enabled: false } as unknown as T;
  }
  if (path === '/api/service/autostart' && method === 'POST') {
    return { ok: true, enabled: Boolean(body.enabled) } as unknown as T;
  }
  if (path === '/api/settings') {
    const config = mockDb.config as any;
    if (!config.ui) config.ui = {};
    const ui = config.ui;
    if (method === 'GET') {
      return {
        port: mockDb.config.port,
        host: mockDb.config.host,
        metrics: mockDb.config.metrics,
        session_ttl_ms: mockDb.config.session_ttl_ms ?? null,
        session_ttl_default_ms: 43_200_000,
        session_ttl_remote_ms: ui.session_ttl_remote_ms ?? null,
        session_max_age_ms: ui.session_max_age_ms ?? null,
        session_max: ui.session_max ?? null,
        revoke_on_unexpose: ui.revoke_on_unexpose === true,
        cors_origins: ui.cors_origins ?? [],
        tools_mode: ui.tools_mode ?? 'merge',
        catalog_url: ui.catalog_url ?? null,
        timezone: ui.timezone ?? null,
        expose: ui.expose !== false,
        expose_tailscale: ui.expose_tailscale !== false,
        expose_cloudflared: ui.expose_cloudflared !== false,
        access: ui.access ?? {},
        onboarded: ui.onboarded !== false,
      } as unknown as T;
    }
    if (method === 'POST') {
      const bodyKeys = Object.keys(body ?? {});
      for (const key of bodyKeys) {
        if (['port', 'host', 'metrics', 'cors_origins', 'tools_mode', 'session_ttl_ms'].includes(key)) {
          (mockDb.config as any)[key] = body[key];
        } else if (
          key !== 'expose' &&
          key !== 'expose_tailscale' &&
          key !== 'expose_cloudflared' &&
          key !== 'access' &&
          key !== 'onboarded' &&
          key !== 'revoke_on_unexpose' &&
          key !== 'session_max' &&
          key !== 'session_ttl_remote_ms' &&
          key !== 'session_max_age_ms' &&
          key !== 'timezone'
        ) {
          ui[key] = body[key];
        } else {
          ui[key] = body[key];
        }
      }
      return mockSettings<T>({ path, method: 'GET', body: null });
    }
  }
  if (path === '/api/storage' && method === 'GET') {
    return {
      config: 1200,
      usage: 830,
      inspector: 300,
      media: 0,
      logs: 2000,
      audit: 148,
      total: 4478,
      inspector_enabled: mockDb.config.storage?.inspector?.enabled === true,
      inspector_trace_cap:
        mockDb.config.storage?.inspector?.trace_cap === null
          ? null
          : (mockDb.config.storage?.inspector?.trace_cap ?? 200),
      retention: {
        usage: mockDb.config.storage?.retention?.usage ?? '30d',
        logs: mockDb.config.storage?.retention?.logs ?? '14d',
        audit: mockDb.config.storage?.retention?.audit ?? '30d',
        inspector: mockDb.config.storage?.retention?.inspector ?? '7d',
      },
      orphan_media: { count: 0, bytes: 0 },
    } as unknown as T;
  }
  if (path === '/api/storage/sweep' && method === 'POST') {
    return { removed: [] } as unknown as T;
  }
  if (path === '/api/storage/clear' && method === 'POST') {
    return { store: body?.store ?? 'all', removed: 0 } as unknown as T;
  }

  throw MISS;
}
