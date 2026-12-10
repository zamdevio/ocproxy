import { loadConfig } from '@ocproxy/core';
import { getUpstreamAdapter } from '@ocproxy/proxy';
import type { CliContext } from './types';

/**
 * Rich model catalog: one normalized ModelInfo per upstream model with
 * pricing, context, capabilities and a description where the platform
 * publishes them. Every extractor is defensive — a field we cannot read
 * stays `undefined` and the UI renders a placeholder instead of failing.
 */

export interface ModelInfo {
  id: string;
  name?: string;
  description?: string;
  context_length?: number;
  max_output?: number;
  /** USD per 1M tokens. */
  pricing_in?: number;
  pricing_out?: number;
  capabilities?: string[];
  quantization?: string;
  created?: string;
  owned_by?: string;
}

export interface RichUpstream {
  name: string;
  type: string;
  enabled: boolean;
  source: 'network' | 'cache' | 'ids';
  error?: string;
  models: ModelInfo[];
}

const RICH_CACHE_VERSION = 1;
const RICH_TTL_MS = 6 * 60 * 60 * 1000;

function perMillion(perToken: unknown): number | undefined {
  const value = Number(perToken);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value * 1_000_000 * 1e4) / 1e4;
}

function firstNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

/** id-derived tags for platforms that publish nothing beyond ids. */
function heuristicCapabilities(id: string): string[] | undefined {
  const tags: string[] = [];
  const lower = id.toLowerCase();
  if (/vision|vl|-v\d|4o|omni|multimodal/.test(lower)) tags.push('vision');
  if (/r1|o1|o3|thinking|reason|deepseek-v4/.test(lower)) tags.push('reasoning');
  if (/claude|gpt|gemini|qwen|llama|mistral/.test(lower)) tags.push('tools');
  return tags.length ? tags : undefined;
}

function fromOpenAiList(data: unknown): ModelInfo[] {
  const list = (data as { data?: Array<Record<string, unknown>> })?.data ?? (data as Array<Record<string, unknown>>);
  if (!Array.isArray(list)) return [];
  const out: ModelInfo[] = [];
  for (const m of list) {
    const id = typeof m.id === 'string' ? m.id : typeof m.name === 'string' ? String(m.name) : null;
    if (!id) continue;
    out.push({
      id,
      name: typeof (m as any).display_name === 'string' ? ((m as any).display_name as string) : undefined,
      created: typeof m.created === 'number' ? new Date((m.created as number) * 1000).toISOString() : undefined,
      owned_by: typeof m.owned_by === 'string' ? m.owned_by : undefined,
    });
  }
  return out;
}

function normalize(name: string, type: string, payload: unknown): ModelInfo[] {
  const data = payload as Record<string, unknown>;
  if (type === 'openrouter') {
    const list = (data?.data ?? []) as Array<Record<string, unknown>>;
    return list
      .map((m) => {
        const pricing = (m.pricing ?? {}) as Record<string, unknown>;
        const arch = (m.architecture ?? {}) as Record<string, unknown>;
        const caps: string[] = [];
        const input = (arch.input_modalities ?? []) as string[];
        const output = (arch.output_modalities ?? []) as string[];
        if (input.includes('image')) caps.push('vision');
        if (output.includes('image')) caps.push('image');
        if (m.supported_parameters) {
          const params = (m.supported_parameters ?? []) as string[];
          if (params.includes('tools')) caps.push('tools');
          if (params.includes('reasoning')) caps.push('reasoning');
        }
        return {
          id: String(m.id ?? ''),
          name: typeof m.name === 'string' ? m.name : undefined,
          description: typeof m.description === 'string' ? m.description.slice(0, 400) : undefined,
          context_length: firstNumber(m.context_length),
          pricing_in: perMillion(pricing.prompt),
          pricing_out: perMillion(pricing.completion),
          capabilities: caps.length ? caps : undefined,
          created: typeof m.created === 'number' ? new Date((m.created as number) * 1000).toISOString() : undefined,
        } satisfies ModelInfo;
      })
      .filter((m) => m.id);
  }
  if (type === 'google') {
    const list = (data?.models ?? []) as Array<Record<string, unknown>>;
    return list
      .map((m) => {
        const rawName = String(m.name ?? '');
        return {
          id: rawName.replace(/^models\//, ''),
          name: typeof m.displayName === 'string' ? m.displayName : undefined,
          description: typeof m.description === 'string' ? m.description.slice(0, 400) : undefined,
          context_length: firstNumber(m.inputTokenLimit),
          max_output: firstNumber(m.outputTokenLimit),
          capabilities: (m.supportedGenerationMethods as string[] | undefined)?.includes('generateContent')
            ? ['generate']
            : undefined,
        } satisfies ModelInfo;
      })
      .filter((m) => m.id);
  }
  if (type === 'anthropic') {
    return fromOpenAiList(payload).map((m) => ({
      ...m,
      name: (payload as any)?.data?.find?.((x: any) => x.id === m.id)?.display_name ?? m.name,
    }));
  }
  if (type === 'venice') {
    return fromOpenAiList(payload).map((m) => {
      const raw = ((payload as any)?.data ?? []).find((x: any) => x.id === m.id) ?? {};
      const caps: string[] = [];
      const capObj = (raw.capabilities ?? {}) as Record<string, unknown>;
      for (const [key, value] of Object.entries(capObj)) {
        if (value === true) caps.push(key === 'function_calling' ? 'tools' : key.replace(/_/g, ' '));
      }
      const pricing = (raw.stats_pricing ?? raw.pricing ?? {}) as Record<string, unknown>;
      return {
        ...m,
        context_length: firstNumber(raw.available_context_tokens),
        quantization: typeof raw.quantization === 'string' ? raw.quantization : undefined,
        pricing_in: perMillion((pricing as any)?.input ?? (pricing as any)?.input_1m),
        pricing_out: perMillion((pricing as any)?.output ?? (pricing as any)?.output_1m),
        capabilities: caps.length ? caps : undefined,
      };
    });
  }
  // OpenAI, DeepSeek, opencode, opencode-free, opencode-console, opencode-go,
  // and any openai-compatible endpoint: { data: [...] } or a bare array.
  const models = fromOpenAiList(payload);
  return models.map((m) => ({ ...m, capabilities: heuristicCapabilities(m.id) }));
}

function cacheFile(ctx: CliContext, name: string): string {
  return ctx.runtime.path.join(ctx.paths.cache, 'models', `info-${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
}

export async function fetchRichUpstream(ctx: CliContext, name: string, refresh = false): Promise<RichUpstream> {
  const config = loadConfig(ctx.configFile, ctx.runtime);
  const cfg = config.upstreams[name];
  const enabled = cfg?.enabled !== false;
  const type = String(cfg?.type ?? 'openai-compatible');
  const file = cacheFile(ctx, name);
  const readCache = (): { at: number; models: ModelInfo[] } | null => {
    try {
      if (ctx.runtime.fs.statKind(file) === 'file') {
        const parsed = JSON.parse(ctx.runtime.fs.readText(file));
        if (Array.isArray(parsed?.models)) return { at: Number(parsed.at) || 0, models: parsed.models as ModelInfo[] };
      }
    } catch {}
    return null;
  };

  if (!cfg) return { name, type, enabled, source: 'ids', models: [] };

  if (!refresh) {
    const cache = readCache();
    if (cache && ctx.runtime.system.now() - cache.at < RICH_TTL_MS) {
      return { name, type, enabled, source: 'cache', models: cache.models };
    }
  }

  try {
    const adapter = getUpstreamAdapter(cfg.type ?? 'openai-compatible');
    const adapterCtx = { cfg, config, protocol: 'openai', incomingPath: '', now: ctx.runtime.system.now() };
    const endpoint = adapter.modelsUrl(adapterCtx);
    if (!endpoint) throw new Error('no models endpoint');
    const res = await ctx.runtime.network.fetch(endpoint, {
      headers: adapter.modelsHeaders(adapterCtx),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = (await res.json()) as unknown;
    const models = normalize(name, type, payload);
    // Merge ids-only cache entries for models the rich payload missed.
    if (models.length === 0) throw new Error('unrecognized payload shape');
    ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(file));
    ctx.runtime.fs.writeText(file, JSON.stringify({ v: RICH_CACHE_VERSION, at: ctx.runtime.system.now(), models }));
    return { name, type, enabled, source: 'network', models };
  } catch (e) {
    const cache = readCache();
    if (cache)
      return { name, type, enabled, source: 'cache', error: String((e as Error).message), models: cache.models };
    // Last resort: the plain id cache from `ocproxy models`.
    try {
      const plain = ctx.runtime.path.join(ctx.paths.cache, 'models', `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
      const parsed = JSON.parse(ctx.runtime.fs.readText(plain));
      const ids = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.ids) ? parsed.ids : [];
      return {
        name,
        type,
        enabled,
        source: 'ids',
        error: String((e as Error).message),
        models: (ids as string[]).map((id) => ({ id })),
      };
    } catch {
      return { name, type, enabled, source: 'ids', error: String((e as Error).message), models: [] };
    }
  }
}

export async function fetchRichCatalog(ctx: CliContext, refresh = false): Promise<RichUpstream[]> {
  const config = loadConfig(ctx.configFile, ctx.runtime);
  const names = Object.keys(config.upstreams);
  return Promise.all(names.map((name) => fetchRichUpstream(ctx, name, refresh)));
}
