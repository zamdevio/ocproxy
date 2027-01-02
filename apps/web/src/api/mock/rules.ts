import { MISS } from './miss';
import { mockDb, mockRule } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockRules<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/rules' && method === 'GET') {
    return { rules: mockDb.config.policies } as unknown as T;
  }
  if (path === '/api/rules' && method === 'POST') {
    const id = body.id || `rule_${Date.now().toString(36)}`;
    if (mockDb.config.policies.some((rule: any) => rule.id === id)) throw new Error(`rule '${id}' already exists`);
    const rule = mockRule({ id, match: {}, action: 'deny' }, body);
    mockDb.config.policies.push(rule);
    return { ok: true, rule, position: mockDb.config.policies.length - 1 } as unknown as T;
  }
  const ruleItem = path.match(/^\/api\/rules\/([^/]+)(\/move)?$/);
  if (ruleItem) {
    const id = decodeURIComponent(ruleItem[1] ?? '');
    const index = mockDb.config.policies.findIndex((rule: any) => rule.id === id);
    if (index < 0) {
      if (method === 'DELETE') return { ok: true, missing: true } as unknown as T;
      throw new Error(`rule '${id}' not found`);
    }
    if (ruleItem[2] && method === 'POST') {
      const [rule] = mockDb.config.policies.splice(index, 1);
      const to = Math.min(Number(body.to), mockDb.config.policies.length);
      mockDb.config.policies.splice(to, 0, rule);
      return { ok: true, id, from: index, to } as unknown as T;
    }
    if (method === 'PATCH') {
      const before = mockDb.config.policies[index];
      const rule = mockRule(before, body);
      mockDb.config.policies[index] = rule;
      return { ok: true, rule, before } as unknown as T;
    }
    if (method === 'DELETE') {
      mockDb.config.policies.splice(index, 1);
      return { ok: true, remaining: mockDb.config.policies.length } as unknown as T;
    }
  }

  if (path === '/api/policies' && method === 'GET') {
    return {
      rules: mockDb.config.policies,
      clients: Object.entries(mockDb.config.clients).map(([name, client]: [string, any]) => ({
        name,
        rpm:
          client.rate_limit?.requests_per_minute ?? (typeof client.rate_limit === 'number' ? client.rate_limit : null),
        allowed_models: client.allowed_models ?? [],
        denied_models: client.denied_models ?? [],
        max_body_bytes: client.max_body_bytes ?? null,
        tools_mode: client.tools_mode ?? null,
        expires_at: client.expires_at ?? 'never',
        upstreams: client.upstreams ?? (client.upstream ? [client.upstream] : []),
      })),
      tools_mode: 'merge',
      upstreams: (mockDb.config.upstreams ?? []).map((u: any) => ({
        name: u.name,
        rpm: u.cfg?.rate_limit?.requests_per_minute ?? null,
        concurrency: u.cfg?.concurrency ?? null,
        enabled: u.enabled !== false,
      })),
      nodes: (mockDb.config.nodes ?? []).map((n: any) => ({
        name: n.name,
        softCap: n.softCap ?? 150,
        enabled: n.enabled !== false,
        usedToday: n.usedToday ?? 0,
        label: n.label ?? null,
      })),
    } as unknown as T;
  }
  if (path.startsWith('/api/policies/tokens/') && method === 'PATCH') {
    const name = decodeURIComponent(path.split('/')[4] ?? '');
    const client = mockDb.config.clients[name];
    if (!client) throw new Error('token not found');
    if (body.rpm === null || body.rpm === '') (client as any).rate_limit = undefined;
    else if (typeof body.rpm === 'number') (client as any).rate_limit = { requests_per_minute: body.rpm };
    if (Array.isArray(body.allowed_models)) client.allowed_models = body.allowed_models;
    if (Array.isArray(body.denied_models)) client.denied_models = body.denied_models;
    if (body.max_body_bytes === null || body.max_body_bytes === '') client.max_body_bytes = undefined;
    else if (typeof body.max_body_bytes === 'number') client.max_body_bytes = body.max_body_bytes;
    if (typeof body.expires_at === 'string') client.expires_at = body.expires_at;
    if (body.tools_mode === null || typeof body.tools_mode === 'string')
      (client as any).tools_mode = body.tools_mode ?? undefined;
    if (Array.isArray(body.upstreams)) {
      client.upstreams = body.upstreams;
      client.upstream = body.upstreams[0];
    }
    return { ok: true, client: { name, ...client } } as unknown as T;
  }
  if (path.startsWith('/api/policies/upstreams/') && method === 'PATCH') {
    const name = decodeURIComponent(path.split('/')[4] ?? '');
    const upstream = (mockDb.config.upstreams ?? []).find((u: any) => u.name === name);
    if (!upstream) throw new Error('provider not found');
    upstream.cfg = upstream.cfg ?? {};
    if (body.rpm === null || body.rpm === '') upstream.cfg.rate_limit = undefined;
    else if (typeof body.rpm === 'number') upstream.cfg.rate_limit = { requests_per_minute: body.rpm };
    if (body.concurrency === null || body.concurrency === '') upstream.cfg.concurrency = undefined;
    else if (typeof body.concurrency === 'number') upstream.cfg.concurrency = body.concurrency;
    if (typeof body.enabled === 'boolean') {
      upstream.enabled = body.enabled;
      upstream.cfg.enabled = body.enabled;
    }
    return { ok: true, upstream: { name } } as unknown as T;
  }
  if (path.startsWith('/api/policies/nodes/') && method === 'PATCH') {
    const name = decodeURIComponent(path.split('/')[4] ?? '');
    const node = (mockDb.config.nodes ?? []).find((n: any) => n.name === name);
    if (!node) throw new Error('node not found');
    if (typeof body.softCap === 'number') node.softCap = body.softCap;
    if (typeof body.enabled === 'boolean') node.enabled = body.enabled;
    return { ok: true, node } as unknown as T;
  }
  throw MISS;
}
