import { nodeNameFromEnrollmentUrl, parseNodeTokenEnrollment } from '../../lib/nodeToken';
import { MISS } from './miss';
import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockNodes<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/nodes' && method === 'GET') {
    return {
      nodes: mockDb.config.nodes.map((n: any) => ({
        ...n,
        token: undefined,
        has_token: Boolean(n.has_token ?? n.token),
      })),
    } as unknown as T;
  }
  if (path === '/api/nodes' && method === 'POST') {
    const { name, url, cap, label, token } = body;
    mockDb.config.nodes.push({
      name,
      url,
      label: label || undefined,
      enabled: true,
      usedToday: 0,
      softCap: cap ?? 150,
      has_token: Boolean(token),
      cooldownUntil: 0,
    });
    return {
      nodes: mockDb.config.nodes.map((n: any) => ({
        ...n,
        token: undefined,
        has_token: Boolean(n.has_token ?? n.token),
      })),
    } as unknown as T;
  }
  if (path === '/api/nodes/enroll' && method === 'POST') {
    const parsed = parseNodeTokenEnrollment(body.enrollment || JSON.stringify(body));
    if (!parsed) throw new Error('invalid enrollment JSON');
    const name = body.name?.trim() || nodeNameFromEnrollmentUrl(parsed.url);
    const existing = mockDb.config.nodes.find(
      (n: any) => n.name === name || ((parsed as any).host_id && n.host_id === (parsed as any).host_id),
    );
    const cap = typeof body.cap === 'number' && body.cap > 0 ? body.cap : 150;
    if (existing) {
      existing.url = parsed.url;
      existing.softCap = cap;
      return {
        ok: true,
        updated: true,
        already_exists: true,
        node: existing,
        token_count: (existing.token_count ?? 1) + 1,
      } as unknown as T;
    }
    const created = {
      name,
      url: parsed.url,
      label: parsed.label,
      host_id: (parsed as any).host_id,
      enabled: true,
      softCap: cap,
      usedToday: 0,
      cooldownUntil: 0,
      has_token: true,
      token_count: 1,
    };
    mockDb.config.nodes.push(created);
    return { ok: true, created: true, node: created, token_count: 1 } as unknown as T;
  }
  if (path === '/api/nodes/test' && method === 'POST') {
    return {
      url: body?.url ?? '',
      ok: true,
      detail: 'HTTP 200',
      host_id: 'mock-host',
      auto_label: 'mock-host · user',
      models_ok: false,
      error: 'no token',
      model_count: 0,
      providers: [],
    } as unknown as T;
  }
  const capsMatch = path.match(/^\/api\/nodes\/([^/]+)\/capabilities$/);
  if (capsMatch && method === 'GET') {
    const name = decodeURIComponent(capsMatch[1] as string);
    return {
      name,
      ok: true,
      error: null,
      at: Date.now(),
      stale: false,
      model_count: 0,
      providers: [],
      models: [],
    } as unknown as T;
  }
  if (path.match(/^\/api\/nodes\/[^/]+\/(probe|wake|reset|enable|disable)$/) && method === 'POST') {
    const parts = path.split('/');
    const name = parts[3];
    const action = parts[4];
    const node = mockDb.config.nodes.find((n: any) => n.name === name);
    if (!node) throw new Error('node not found');
    if (action === 'enable' || action === 'disable') {
      node.enabled = action === 'enable';
      return { ok: true, node: { ...node, token: undefined, has_token: Boolean(node.has_token) } } as unknown as T;
    }
    if (action === 'reset') {
      node.usedToday = 0;
      node.cooldownUntil = 0;
      node.lastError = undefined;
      return {
        ok: true,
        node: { ...node, token: undefined, has_token: Boolean(node.has_token) },
        counters: 'reset',
        cooldown: 'cleared',
      } as unknown as T;
    }
    node.lastProbe = { at: Date.now(), ok: true, detail: 'HTTP 200' };
    node.cooldownUntil = 0;
    return {
      ok: true,
      action,
      node: { ...node, token: undefined, has_token: Boolean(node.has_token) },
      reachable: true,
      detail: 'HTTP 200',
      latency_ms: 12,
    } as unknown as T;
  }
  if (path.match(/^\/api\/nodes\/(probe|wake|reset)$/) && method === 'POST') {
    const action = path.split('/')[3];
    if (action === 'reset') {
      for (const node of mockDb.config.nodes) {
        node.usedToday = 0;
        node.cooldownUntil = 0;
      }
      return { ok: true, reset: mockDb.config.nodes.length, counters: 'reset', cooldown: 'cleared' } as unknown as T;
    }
    return {
      ok: true,
      action,
      nodes: mockDb.config.nodes.map((n: any) => ({
        name: n.name,
        reachable: true,
        detail: 'HTTP 200',
        latency_ms: 12,
      })),
    } as unknown as T;
  }
  if (path.startsWith('/api/nodes/') && method === 'PATCH') {
    const name = path.split('/')[3];
    const node = mockDb.config.nodes.find((n: any) => n.name === name);
    if (!node) throw new Error('node not found');
    if (typeof body.url === 'string' && body.url.trim()) node.url = body.url.trim();
    if (body.label === null || body.label === '') node.label = undefined;
    else if (typeof body.label === 'string') node.label = body.label;
    if (typeof body.cap === 'number' && body.cap > 0) node.softCap = body.cap;
    if (body.token === null || body.token === '') node.has_token = false;
    else if (typeof body.token === 'string' && body.token) node.has_token = true;
    if (typeof body.enabled === 'boolean') node.enabled = body.enabled;
    return { ok: true, node: { ...node, token: undefined, has_token: Boolean(node.has_token) } } as unknown as T;
  }
  if (path.startsWith('/api/nodes/') && method === 'DELETE') {
    const name = path.split('/')[3];
    mockDb.config.nodes = mockDb.config.nodes.filter((n: any) => n.name !== name);
    return {
      nodes: mockDb.config.nodes.map((n: any) => ({
        ...n,
        token: undefined,
        has_token: Boolean(n.has_token ?? n.token),
      })),
    } as unknown as T;
  }

  throw MISS;
}
