import { MISS } from './miss';
import { mockAudit, mockAuditPush, mockDb, mockTokenView } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockTokens<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/tokens' && method === 'GET') {
    return {
      tokens: Object.entries(mockDb.config.clients)
        .filter(([name]) => name !== 'playground')
        .map(([name, client]) => mockTokenView(name, client)),
    } as unknown as T;
  }

  if (path.startsWith('/api/audit') && method === 'GET') {
    const name = new URL(path, 'http://mock').searchParams.get('name');
    return { audit: mockAudit.filter((row) => !name || row.subject === name) } as unknown as T;
  }

  if (path.endsWith('/rename') && path.startsWith('/api/tokens/') && method === 'POST') {
    const name = decodeURIComponent(path.split('/')[3] ?? '');
    const client = mockDb.config.clients[name];
    if (!client) throw new Error(`token '${name}' not found`);
    if (mockDb.config.clients[body.to]) throw new Error(`token '${body.to}' already exists`);
    delete mockDb.config.clients[name];
    mockDb.config.clients[body.to] = client;
    mockAuditPush('token.renamed', body.to, `from=${name}`);
    return { ok: true, token: mockTokenView(body.to, client) } as unknown as T;
  }

  if (/^\/api\/tokens\/[^/]+$/.test(path) && (method === 'GET' || method === 'PATCH')) {
    const name = decodeURIComponent(path.split('/')[3] ?? '');
    const client = mockDb.config.clients[name];
    if (!client) throw new Error(`token '${name}' not found`);
    if (method === 'PATCH') {
      if (body.rpm !== undefined) (client as any).rate_limit = body.rpm === null ? undefined : body.rpm;
      if (Array.isArray(body.upstreams)) client.upstreams = body.upstreams;
      for (const key of ['allowed_models', 'denied_models', 'max_body_bytes', 'tools_mode']) {
        if (body[key] !== undefined) (client as any)[key] = body[key] ?? undefined;
      }
      if (typeof body.expires === 'string') client.expires_at = body.expires || 'never';
      mockAuditPush('token.updated', name, Object.keys(body).join(' '));
      return { ok: true, token: mockTokenView(name, client) } as unknown as T;
    }
    return mockTokenView(name, client) as unknown as T;
  }

  if (path === '/api/tokens' && method === 'POST') {
    const name = body.name || `client-${Date.now()}`;
    const token = `ocp_${Math.random().toString(36).substring(2, 10)}${Math.random().toString(36).substring(2, 10)}`;
    const expires = body.expires || '2027-01-01T00:00:00Z';
    mockDb.config.clients[name] = {
      token_prefix: token.substring(0, 8),
      scopes: ['proxy'],
      upstreams: body.upstreams?.length ? body.upstreams : ['anthropic', 'openai'],
      upstream: 'anthropic',
      allowed_models: Array.isArray(body.allowed_models) ? body.allowed_models : undefined,
      denied_models: Array.isArray(body.denied_models) ? body.denied_models : undefined,
      expires_at: expires,
      rate_limit: 60,
    };
    mockAuditPush('token.created', name, '');
    return {
      name,
      token,
      expires,
      upstreams: mockDb.config.clients[name].upstreams,
      upstreams_defaulted: !body.upstreams?.length,
    } as unknown as T;
  }

  if (path.startsWith('/api/tokens/') && path.endsWith('/rotate') && method === 'POST') {
    const name = path.split('/')[3];
    const token = `ocp_${Math.random().toString(36).substring(2, 10)}${Math.random().toString(36).substring(2, 10)}`;
    if (mockDb.config.clients[name]) {
      mockDb.config.clients[name].token_prefix = token.substring(0, 12);
    }
    const grace = Number(body?.grace_hours ?? 24);
    const graceEnd = grace > 0 ? new Date(Date.now() + grace * 3_600_000).toISOString() : null;
    mockAuditPush('token.rotated', name, graceEnd ? `grace until ${graceEnd}` : 'no grace window');
    return { name, token, prefix: token.substring(0, 12), grace_expires_at: graceEnd } as unknown as T;
  }

  if (path.startsWith('/api/tokens/') && method === 'DELETE') {
    const name = decodeURIComponent(path.split('/')[3] ?? '');
    delete mockDb.config.clients[name];
    mockAuditPush('token.removed', name, '');
    return { ok: true } as unknown as T;
  }

  throw MISS;
}
