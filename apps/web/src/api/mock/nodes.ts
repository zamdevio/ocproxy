import { nodeNameFromEnrollmentUrl, parseNodeTokenEnrollment } from '../../lib/nodeToken';
import { MISS } from './miss';
import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

type MockNodeLink = {
  name: string;
  prefix: string;
  upstreams: string[];
  scopes: string[];
  allowed_models?: string[];
  denied_models?: string[];
  rate_limit_rpm?: number;
  last_used_at: number | null;
  issued_at: string | null;
  expires_at: string | null;
};

function nodeLinks(): MockNodeLink[] {
  const store = mockDb as unknown as { nodeLinks?: MockNodeLink[] };
  if (!store.nodeLinks) {
    store.nodeLinks = [
      {
        name: 'ns_mock_worker',
        prefix: 'ocp_mocklink',
        upstreams: ['anthropic'],
        scopes: ['proxy'],
        allowed_models: ['claude-3-5-haiku-20241022'],
        last_used_at: null,
        issued_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      },
    ];
  }
  return store.nodeLinks;
}

const minted = (body: any) => ({
  name: body.name || `ns_mock_${Math.random().toString(36).slice(2, 6)}`,
  token: `ocp_${Math.random().toString(36).slice(2, 12)}`,
  enrollment: JSON.stringify({
    v: 1,
    kind: 'ocproxy-node-link',
    url: body.url || 'http://127.0.0.1:7410',
    token: 'ocp_mock',
  }),
  url: body.url || 'http://127.0.0.1:7410',
  prefix: 'ocp_mock',
  issued_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  host_id: 'mock-host',
});

export function mockNodes<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/node-links' && method === 'GET') {
    return { links: nodeLinks() } as unknown as T;
  }
  if (path === '/api/node-links' && method === 'POST') {
    const info = minted(body ?? {});
    nodeLinks().unshift({
      name: info.name,
      prefix: info.prefix,
      upstreams: body?.upstreams?.length ? body.upstreams : ['anthropic'],
      scopes: ['proxy'],
      allowed_models: body?.allowed_models,
      denied_models: body?.denied_models,
      last_used_at: null,
      issued_at: info.issued_at,
      expires_at: info.expires_at,
    });
    return info as unknown as T;
  }
  const rotateLink = path.match(/^\/api\/node-links\/([^/]+)\/rotate$/);
  if (rotateLink && method === 'POST') {
    const from = decodeURIComponent(rotateLink[1] as string);
    const existing = nodeLinks().find((row) => row.name === from);
    if (!existing) throw new Error(`enrollment client '${from}' not found`);
    const info = minted({ ...body, name: `${from}_2` });
    nodeLinks().unshift({
      ...existing,
      name: info.name,
      prefix: info.prefix,
      issued_at: info.issued_at,
      expires_at: info.expires_at,
      last_used_at: null,
    });
    return { ...info, from } as unknown as T;
  }
  const linkItem = path.match(/^\/api\/node-links\/([^/]+)$/);
  if (linkItem && method === 'PATCH') {
    const name = decodeURIComponent(linkItem[1] as string);
    const row = nodeLinks().find((item) => item.name === name);
    if (!row) throw new Error(`enrollment client '${name}' not found`);
    if (Array.isArray(body?.upstreams)) row.upstreams = body.upstreams;
    if (Array.isArray(body?.allowed_models)) row.allowed_models = body.allowed_models;
    if (Array.isArray(body?.denied_models)) row.denied_models = body.denied_models;
    if (typeof body?.expires === 'string') row.expires_at = body.expires;
    return { ok: true, link: row } as unknown as T;
  }
  if (linkItem && method === 'DELETE') {
    const name = decodeURIComponent(linkItem[1] as string);
    const store = mockDb as unknown as { nodeLinks?: MockNodeLink[] };
    store.nodeLinks = nodeLinks().filter((row) => row.name !== name);
    return { ok: true } as unknown as T;
  }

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
