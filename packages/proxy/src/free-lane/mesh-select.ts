import type { RuntimeAdapters } from '@ocproxy/core';

export type MeshNodeRecord = {
  name: string;
  url: string;
  /** @deprecated Prefer `tokens`; kept for older nodes.json. */
  token?: string;
  /** Multiple enrolled session tokens for the same worker host. */
  tokens?: Array<{ token: string; prefix?: string; enrolled_at?: string; expires_at?: string }>;
  enabled: boolean;
  cooldownUntil?: number;
};

function meshNodeBearer(node: MeshNodeRecord, now: number): string | undefined {
  if (Array.isArray(node.tokens)) {
    for (const row of node.tokens) {
      if (!row?.token) continue;
      if (!row.expires_at || row.expires_at === 'never') return row.token;
      const expires = Date.parse(row.expires_at);
      if (Number.isFinite(expires) && expires > now) return row.token;
    }
    return undefined;
  }
  return node.token;
}

type NodeModelsCache = {
  v: 1;
  at: number;
  models: Array<{ providerType: string; modelId: string; upstream: string }>;
};

export type MeshNodeBackend = {
  kind: 'node';
  node: string;
  url: string;
  token: string;
  providerType: string;
  modelId: string;
  upstreamLabel: string;
};

/** Per-backend instance cooldown (429/5xx). Key: `node:name/upstream` or `local:name`. */
export type MeshCooldownMap = Map<string, number>;

const DEFAULT_INSTANCE_COOLDOWN_MS = 60_000;

export function meshBackendKey(kind: 'local' | 'node', name: string, upstream?: string): string {
  return kind === 'local' ? `local:${name}` : `node:${name}/${upstream ?? '*'}`;
}

export function readMeshNodes(runtime: RuntimeAdapters, nodesPath: string): MeshNodeRecord[] {
  if (runtime.fs.statKind(nodesPath) !== 'file') return [];
  try {
    const parsed = JSON.parse(runtime.fs.readText(nodesPath)) as { nodes?: MeshNodeRecord[] };
    return Array.isArray(parsed.nodes) ? parsed.nodes : [];
  } catch {
    return [];
  }
}

function readNodeModelCache(runtime: RuntimeAdapters, cacheDir: string, nodeName: string): NodeModelsCache | null {
  const file = runtime.path.join(cacheDir, 'models', `node-${nodeName.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
  try {
    if (runtime.fs.statKind(file) !== 'file') return null;
    const parsed = JSON.parse(runtime.fs.readText(file)) as NodeModelsCache;
    if (parsed?.v !== 1 || !Array.isArray(parsed.models)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Node backends that advertise this model (from last probe cache).
 * Skips disabled nodes, nodes without tokens, whole-node cooldown, and instance cooldown.
 */
export function listNodeBackendsForModel(
  runtime: RuntimeAdapters,
  nodesPath: string,
  cacheDir: string,
  modelId: string,
  providerType: string | undefined,
  now: number,
  instanceCooldown: MeshCooldownMap,
): MeshNodeBackend[] {
  const out: MeshNodeBackend[] = [];
  for (const node of readMeshNodes(runtime, nodesPath)) {
    const bearer = meshNodeBearer(node, now);
    if (!node.enabled || !bearer || !node.url) continue;
    if (typeof node.cooldownUntil === 'number' && node.cooldownUntil > now) continue;
    const cache = readNodeModelCache(runtime, cacheDir, node.name);
    if (!cache) continue;
    for (const entry of cache.models) {
      if (entry.modelId !== modelId) continue;
      if (providerType && entry.providerType !== providerType) continue;
      const key = meshBackendKey('node', node.name, entry.upstream);
      const until = instanceCooldown.get(key) ?? 0;
      if (until > now) continue;
      out.push({
        kind: 'node',
        node: node.name,
        url: node.url,
        token: bearer,
        providerType: entry.providerType,
        modelId: entry.modelId,
        upstreamLabel: entry.upstream,
      });
    }
  }
  return out;
}

export function markMeshInstanceCooldown(
  map: MeshCooldownMap,
  key: string,
  now: number,
  ms = DEFAULT_INSTANCE_COOLDOWN_MS,
): void {
  map.set(key, now + ms);
}

/** Persist whole-node cooldown on unreachable/auth into nodes.json. */
export function markMeshNodeUnreachable(
  runtime: RuntimeAdapters,
  nodesPath: string,
  nodeName: string,
  now: number,
  ms = DEFAULT_INSTANCE_COOLDOWN_MS,
): void {
  const nodes = readMeshNodes(runtime, nodesPath);
  const node = nodes.find((n) => n.name === nodeName);
  if (!node) return;
  node.cooldownUntil = now + ms;
  try {
    runtime.fs.mkdirp(runtime.path.dirname(nodesPath));
    runtime.fs.writeText(nodesPath, `${JSON.stringify({ nodes }, null, 2)}\n`);
    runtime.fs.chmod(nodesPath, 0o600);
  } catch {
    /* ignore */
  }
}
