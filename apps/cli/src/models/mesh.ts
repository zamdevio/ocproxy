import type { NodeRecord } from '../nodes/record';
import { nodeBearerTokens } from '../nodes/record';
import type { CliContext } from '../types';
import { type ModelInfo, type RichUpstream, fetchRichCatalog } from './rich';

/** Mesh catalog TTL — design default ~10 minutes. */
export const MESH_CATALOG_TTL_MS = 10 * 60 * 1000;

export type MeshBackend = { kind: 'local'; upstream: string } | { kind: 'node'; node: string; upstream: string };

export type MeshCatalogEntry = {
  providerType: string;
  modelId: string;
  backends: MeshBackend[];
  /** Display / rich metadata from the first contributing source. */
  info?: ModelInfo;
};

export type MeshCatalog = {
  at: number;
  stale: boolean;
  entries: MeshCatalogEntry[];
  local: RichUpstream[];
  nodes: Array<{
    name: string;
    ok: boolean;
    error?: string;
    at: number;
    stale: boolean;
    models: Array<{ providerType: string; modelId: string; upstream: string; info?: ModelInfo }>;
  }>;
};

export type NodeModelRow = {
  providerType: string;
  modelId: string;
  upstream: string;
  info?: ModelInfo;
};

export interface NodeCapabilityProvider {
  upstream: string;
  providerType: string;
  models: string[];
}

type NodeModelsCache = {
  v: 1;
  at: number;
  models: NodeModelRow[];
};

/** Group a node model probe into provider/upstream buckets with sorted model ids. */
export function groupNodeModels(models: NodeModelRow[]): NodeCapabilityProvider[] {
  const groups = new Map<string, { upstream: string; providerType: string; models: Set<string> }>();
  for (const model of models) {
    if (!model.modelId) continue;
    const key = `${model.upstream}\0${model.providerType}`;
    let group = groups.get(key);
    if (!group) {
      group = { upstream: model.upstream, providerType: model.providerType, models: new Set() };
      groups.set(key, group);
    }
    group.models.add(model.modelId);
  }
  return [...groups.values()]
    .map((group) => ({
      upstream: group.upstream,
      providerType: group.providerType,
      models: [...group.models].sort((a, b) => a.localeCompare(b)),
    }))
    .sort((a, b) => a.upstream.localeCompare(b.upstream) || a.providerType.localeCompare(b.providerType));
}

function nodeCacheFile(ctx: CliContext, nodeName: string): string {
  return ctx.runtime.path.join(ctx.paths.cache, 'models', `node-${nodeName.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
}

function readNodeCache(ctx: CliContext, nodeName: string): NodeModelsCache | null {
  try {
    const file = nodeCacheFile(ctx, nodeName);
    if (ctx.runtime.fs.statKind(file) !== 'file') return null;
    const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as NodeModelsCache;
    if (parsed?.v !== 1 || !Array.isArray(parsed.models)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeNodeCache(ctx: CliContext, nodeName: string, models: NodeModelsCache['models']): void {
  const file = nodeCacheFile(ctx, nodeName);
  ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(file));
  ctx.runtime.fs.writeText(
    file,
    `${JSON.stringify({ v: 1, at: ctx.runtime.system.now(), models } satisfies NodeModelsCache)}\n`,
  );
}

function catalogKey(providerType: string, modelId: string): string {
  return `${providerType}\0${modelId}`;
}

/** Fetch a worker's advertised models with explicit bearer(s); no cache read/write. */
export async function probeAdvertisedModels(
  ctx: CliContext,
  url: string,
  bearers: string[],
): Promise<{ ok: boolean; error?: string; models: NodeModelRow[] }> {
  if (bearers.length === 0) return { ok: false, error: 'no token', models: [] };
  const paths = ['/v1/models', '/openai/v1/models'];
  let lastError = 'unreachable';
  for (const bearer of bearers) {
    for (const path of paths) {
      try {
        const res = await ctx.runtime.network.fetch(new URL(path, url), {
          headers: { Authorization: `Bearer ${bearer}`, accept: 'application/json' },
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) {
          lastError = `HTTP ${res.status}`;
          continue;
        }
        const payload = (await res.json()) as { data?: unknown[]; models?: unknown[] };
        const rows = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.models) ? payload.models : [];
        const models: NodeModelRow[] = [];
        for (const row of rows) {
          if (!row || typeof row !== 'object') continue;
          const rec = row as Record<string, unknown>;
          const modelId =
            typeof rec.id === 'string'
              ? rec.id.replace(/^models\//, '')
              : typeof rec.name === 'string'
                ? String(rec.name).replace(/^models\//, '')
                : null;
          if (!modelId) continue;
          const upstream =
            typeof rec.owned_by === 'string' && rec.owned_by
              ? rec.owned_by
              : typeof rec.ownedBy === 'string'
                ? rec.ownedBy
                : 'remote';
          const providerType =
            typeof rec.provider === 'string' && rec.provider
              ? rec.provider
              : typeof rec.provider_type === 'string'
                ? rec.provider_type
                : 'openai-compatible';
          models.push({
            providerType,
            modelId,
            upstream,
            info: {
              id: modelId,
              owned_by: upstream,
              name: typeof rec.display_name === 'string' ? rec.display_name : undefined,
            },
          });
        }
        return { ok: true, models };
      } catch (e) {
        lastError = String((e as Error).message);
      }
    }
  }
  return { ok: false, error: lastError, models: [] };
}

/** Probe worker /v1/models (fallback /openai/v1/models) with the stored node bearer. */
export async function probeNodeModels(
  ctx: CliContext,
  node: NodeRecord,
  refresh = false,
): Promise<{
  ok: boolean;
  error?: string;
  at: number;
  stale: boolean;
  models: NodeModelRow[];
}> {
  const cached = readNodeCache(ctx, node.name);
  const now = ctx.runtime.system.now();
  if (!refresh && cached && now - cached.at < MESH_CATALOG_TTL_MS) {
    return { ok: true, at: cached.at, stale: false, models: cached.models };
  }
  const bearers = nodeBearerTokens(node);
  const probed = await probeAdvertisedModels(ctx, node.url, bearers);
  if (probed.ok) {
    writeNodeCache(ctx, node.name, probed.models);
    return { ok: true, at: now, stale: false, models: probed.models };
  }
  if (cached) {
    return { ok: false, error: probed.error, at: cached.at, stale: true, models: cached.models };
  }
  return { ok: false, error: probed.error, at: now, stale: false, models: [] };
}

/**
 * Merged provider-first catalog: (providerType, modelId) → local + node backends.
 * Trust: node probe already reflects worker token allowlist (worker /v1/models).
 */
export async function fetchMeshCatalog(ctx: CliContext, nodes: NodeRecord[], refresh = false): Promise<MeshCatalog> {
  const local = await fetchRichCatalog(ctx, refresh);
  const nodeResults = await Promise.all(
    nodes
      .filter((n) => n.enabled)
      .map(async (node) => {
        const probed = await probeNodeModels(ctx, node, refresh);
        return { name: node.name, ...probed };
      }),
  );

  const map = new Map<string, MeshCatalogEntry>();

  const upsert = (providerType: string, modelId: string, backend: MeshBackend, info?: ModelInfo) => {
    const key = catalogKey(providerType, modelId);
    let entry = map.get(key);
    if (!entry) {
      entry = { providerType, modelId, backends: [], info };
      map.set(key, entry);
    } else if (!entry.info && info) {
      entry.info = info;
    }
    const dup = entry.backends.some((b) => {
      if (b.kind !== backend.kind) return false;
      if (b.kind === 'local' && backend.kind === 'local') return b.upstream === backend.upstream;
      if (b.kind === 'node' && backend.kind === 'node') {
        return b.node === backend.node && b.upstream === backend.upstream;
      }
      return false;
    });
    if (!dup) entry.backends.push(backend);
  };

  for (const upstream of local) {
    const providerType = upstream.type || 'openai-compatible';
    for (const model of upstream.models) {
      upsert(providerType, model.id, { kind: 'local', upstream: upstream.name }, model);
    }
  }

  for (const node of nodeResults) {
    for (const model of node.models) {
      upsert(
        model.providerType,
        model.modelId,
        { kind: 'node', node: node.name, upstream: model.upstream },
        model.info,
      );
    }
  }

  const entries = [...map.values()].sort((a, b) => {
    const p = a.providerType.localeCompare(b.providerType);
    return p !== 0 ? p : a.modelId.localeCompare(b.modelId);
  });

  return {
    at: ctx.runtime.system.now(),
    stale: nodeResults.some((n) => n.stale),
    entries,
    local,
    nodes: nodeResults,
  };
}
