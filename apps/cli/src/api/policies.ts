import { createConfigStore, createUpstreamAccessor } from '@ocproxy/core';
import { readNodes, updateNode } from '../control/nodes';
import type { CliContext } from '../types';
import { json, readBody } from './util';

/** Legacy aggregate `/api/policies` view and `/api/policies/nodes/:name` patch. */
export async function handlePolicies(ctx: CliContext, req: Request, url: URL): Promise<Response> {
  const path = url.pathname;
  if (path === '/api/policies' && req.method === 'GET') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    const cfg = store.read();
    const accessor = createUpstreamAccessor(store, ctx.runtime, 'dashboard');
    const nodes = readNodes(ctx).map((node) => ({
      name: node.name,
      softCap: node.softCap,
      enabled: node.enabled !== false,
      usedToday: node.usedToday,
      label: node.label ?? null,
      url: node.url,
    }));
    return json(200, {
      rules: cfg.rules,
      clients: Object.entries(cfg.clients).map(([name, client]) => ({
        name,
        rpm: client.rate_limit?.requests_per_minute ?? null,
        allowed_models: client.allowed_models ?? [],
        denied_models: client.denied_models ?? [],
        max_body_bytes: client.max_body_bytes ?? null,
        tools_mode: client.tools_mode ?? null,
        expires_at: client.expires_at ?? 'never',
        upstreams: client.upstreams ?? (client.upstream ? [client.upstream] : []),
        scopes: client.scopes ?? ['proxy'],
        protocol: client.protocol ?? 'openai',
      })),
      upstreams: accessor.list().map((view) => ({
        name: view.name,
        type: view.type,
        base_url: view.baseUrl ?? null,
        rpm: view.cfg.rate_limit?.requests_per_minute ?? null,
        concurrency: view.cfg.concurrency ?? null,
        enabled: view.enabled,
        builtin: view.builtin,
        default: cfg.defaults?.upstream === view.name,
      })),
      nodes,
      tools_mode: cfg.tools_mode ?? 'merge',
    });
  }
  const nodeMatch = path.match(/^\/api\/policies\/nodes\/([^/]+)$/);
  if (nodeMatch && req.method === 'PATCH') {
    const name = decodeURIComponent(nodeMatch[1] as string);
    const body = (await readBody(req)) as { softCap?: number; enabled?: boolean };
    const node = updateNode(ctx, name, { cap: body.softCap, enabled: body.enabled }, 'dashboard');
    return json(200, {
      ok: true,
      node: {
        name: node.name,
        softCap: node.softCap,
        enabled: node.enabled !== false,
        usedToday: node.usedToday,
        label: node.label ?? null,
      },
    });
  }
  if (path === '/api/policies' || nodeMatch) return json(405, { error: 'method not allowed' });
  return json(404, { error: 'not found' });
}
