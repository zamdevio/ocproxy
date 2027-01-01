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
      expose: (mockDb.config as any).expose !== false,
      expose_tailscale: mockDb.config.expose_tailscale !== false,
      expose_cloudflared: mockDb.config.expose_cloudflared !== false,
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
  if (path === '/api/settings' && method === 'GET') {
    return {
      port: mockDb.config.port,
      host: mockDb.config.host,
      metrics: mockDb.config.metrics,
      session_ttl_ms: mockDb.config.session_ttl_ms ?? null,
      session_ttl_default_ms: 43_200_000,
      session_ttl_remote_ms: (mockDb.config as any).session_ttl_remote_ms ?? null,
      session_max_age_ms: (mockDb.config as any).session_max_age_ms ?? null,
      session_max: (mockDb.config as any).session_max ?? null,
      revoke_on_unexpose: (mockDb.config as any).revoke_on_unexpose === true,
      cors_origins: (mockDb.config as any).cors_origins ?? [],
      tools_mode: (mockDb.config as any).tools_mode ?? 'merge',
      catalog_url: (mockDb.config as any).catalog_url ?? null,
      timezone: (mockDb.config as any).timezone ?? null,
      expose: (mockDb.config as any).expose !== false,
      expose_tailscale: (mockDb.config as any).expose_tailscale !== false,
      expose_cloudflared: (mockDb.config as any).expose_cloudflared !== false,
      access: (mockDb.config as any).ui?.access ?? {},
      onboarded: (mockDb.config as any).ui?.onboarded !== false,
    } as unknown as T;
  }
  if (path === '/api/settings' && method === 'POST') {
    Object.assign(mockDb.config, body);
    return { ok: true } as unknown as T;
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
