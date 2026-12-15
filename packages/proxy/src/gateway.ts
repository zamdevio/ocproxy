import { type Config, type RuntimeAdapters, loadConfig } from '@ocproxy/core';
import { bearerClient } from './client-auth';
import { checkUpstreamUrl } from './guards';
import { type NodeStateMap, type PoolNode, markFailure, markSuccess, selectNode } from './node-router';

export interface GatewayOptions {
  runtime: RuntimeAdapters;
  configPath: string;
  nodesPath: string;
  /**
   * Mount prefix on the unified service (locked: `/gateway`).
   * Empty/undefined = root (legacy standalone process).
   */
  prefix?: string;
}

interface NodeStore {
  nodes: PoolNode[];
}

function readNodes(runtime: RuntimeAdapters, nodesPath: string): PoolNode[] {
  if (runtime.fs.statKind(nodesPath) !== 'file') return [];
  try {
    const parsed = JSON.parse(runtime.fs.readText(nodesPath)) as Partial<NodeStore>;
    return (parsed.nodes ?? []).map((node) => ({
      ...node,
      enabled: node.enabled ?? true,
      softCap: node.softCap ?? 150,
      usedToday: node.usedToday ?? 0,
      cooldownUntil: node.cooldownUntil ?? 0,
    }));
  } catch {
    return [];
  }
}

function writeNodes(runtime: RuntimeAdapters, nodesPath: string, nodes: PoolNode[]): void {
  try {
    runtime.fs.mkdirp(runtime.path.dirname(nodesPath));
    runtime.fs.writeText(nodesPath, `${JSON.stringify({ nodes }, null, 2)}\n`);
    runtime.fs.chmod(nodesPath, 0o600);
  } catch {
    /* counters are best effort */
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function normalizePrefix(prefix: string | undefined): string {
  if (!prefix) return '';
  const trimmed = prefix.replace(/\/+$/, '');
  return trimmed === '/' ? '' : trimmed;
}

/** Strip mount prefix so workers see `/openai/v1/...` not `/gateway/openai/v1/...`. */
export function stripGatewayPrefix(pathname: string, prefix: string): string {
  if (!prefix) return pathname;
  if (pathname === prefix) return '/';
  if (pathname.startsWith(`${prefix}/`)) {
    const rest = pathname.slice(prefix.length);
    return rest.length > 0 ? rest : '/';
  }
  return pathname;
}

function clientHasGatewayScope(client: { scopes?: string[] }): boolean {
  const scopes = client.scopes ?? ['proxy'];
  return scopes.includes('gateway');
}

export function createGatewayHandler({ runtime, configPath, nodesPath, prefix: rawPrefix }: GatewayOptions) {
  const states: NodeStateMap = new Map();
  const sticky = new Map<string, { name: string; at: number }>();
  const prefix = normalizePrefix(rawPrefix);
  const healthPath = prefix ? `${prefix}/health` : '/health';

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'GET' && (url.pathname === healthPath || (!prefix && url.pathname === '/health'))) {
      return json(200, { ok: true, pool: true, ...(prefix ? { prefix } : {}) });
    }

    let config: Config;
    try {
      config = loadConfig(configPath, runtime);
    } catch {
      return json(500, { error: 'Invalid configuration' });
    }

    const client = bearerClient(req, config, runtime);
    if (!client) return json(401, { error: 'Invalid or missing token' });
    if (!clientHasGatewayScope(client)) {
      return json(403, { error: 'token lacks gateway scope', hint: 'mint with --scopes gateway' });
    }

    const now = runtime.system.now();
    const options = {
      cooldownMs: config.nodes?.cooldown_ms ?? 60_000,
      softCapDefault: config.nodes?.soft_cap_default ?? 150,
    };
    const nodes = readNodes(runtime, nodesPath);
    if (nodes.length === 0) return json(503, { error: 'no nodes registered' });

    const stickyTtl = config.nodes?.sticky_ttl_ms ?? 600_000;
    const stickyEntry = sticky.get(client.name);
    const stickyName = stickyEntry && now - stickyEntry.at < stickyTtl ? stickyEntry.name : null;
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
    const forwardPath = stripGatewayPrefix(url.pathname, prefix);

    const attempts = Math.max(1, Math.min(config.nodes?.retries ?? 2, nodes.length));
    const tried = new Set<string>();
    let lastStatus = 502;
    let lastReason = 'no node available';

    for (let attempt = 0; attempt < attempts; attempt++) {
      const node = selectNode(nodes, states, stickyName, now, options);
      if (!node || tried.has(node.name)) break;
      tried.add(node.name);

      const target = new URL(`${forwardPath}${url.search}`, node.url);
      const nodeCheck = checkUpstreamUrl(target);
      if (!nodeCheck.ok) {
        markFailure(states, node, now, options);
        lastStatus = 502;
        lastReason = `node ${node.name}: url rejected`;
        continue;
      }
      const headers = new Headers(req.headers);
      headers.delete('host');
      headers.delete('content-length');
      if (node.token) headers.set('authorization', `Bearer ${node.token}`);

      try {
        const upstream = await runtime.network.fetch(target, {
          method: req.method,
          headers,
          body,
          signal: req.signal,
        });
        if (upstream.status === 429) {
          markFailure(states, node, now, options);
          lastStatus = 429;
          lastReason = `node ${node.name}: rate limited (429)`;
          continue;
        }
        markSuccess(states, node, now);
        sticky.set(client.name, { name: node.name, at: now });
        writeNodes(runtime, nodesPath, nodes);
        const out = new Headers(upstream.headers);
        out.delete('content-length');
        out.delete('content-encoding');
        return new Response(upstream.body, { status: upstream.status, headers: out });
      } catch {
        markFailure(states, node, now, options);
        lastStatus = 502;
        lastReason = `node ${node.name}: unreachable`;
      }
    }

    return json(lastStatus === 429 ? 429 : 502, {
      error: 'no node available',
      status: lastStatus,
      reason: lastReason,
    });
  };
}
