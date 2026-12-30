import { type Config, type FormatType, appendAudit, createConfigStore, createUpstreamAccessor } from '@ocproxy/core';
import { formatProbeRequest, formatProbeVerdict, nativeFormatForType } from '@ocproxy/proxy';
import { ControlError } from '.';
import type { CliContext } from '../types';

/**
 * Shared two-mode translation control for the CLI and dashboard API. No
 * printing or process exit; callers map ControlError to their output shape.
 */

export const FORMATS: readonly FormatType[] = ['openai', 'anthropic', 'gemini'];
const DEFAULT_PROBE_MODELS: Record<FormatType, string> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  gemini: 'gemini-2.5-flash',
};

export interface FormatEntry {
  type: FormatType;
  probe: 'untested' | 'passed' | 'failed';
}

export interface ProbeOutcome {
  upstream: string;
  format: FormatType;
  probe: 'passed' | 'failed';
  status: number | null;
  error?: string;
  model: string;
}

export function parseFormat(raw: string): FormatType {
  if (!(FORMATS as readonly string[]).includes(raw)) {
    throw new ControlError(`format must be one of: ${FORMATS.join(', ')}`);
  }
  return raw as FormatType;
}

/** A token inherits every passed format on its scoped upstreams, automatically. */
export function clientFormats(cfg: Config, clientName: string): FormatType[] {
  const client = cfg.clients[clientName];
  if (!client) return [];
  const names = client.upstreams ?? (client.upstream ? [client.upstream] : []);
  const inherited = new Set<FormatType>();
  for (const name of names) {
    const upstream = cfg.upstreams[name];
    const formats = upstream?.formats;
    if (!formats || formats.length === 0) {
      if (upstream?.type === 'anthropic') inherited.add('anthropic');
      else if (upstream?.type === 'google') inherited.add('gemini');
      else if (upstream) inherited.add('openai');
      continue;
    }
    for (const entry of formats) {
      if (entry.probe === 'passed') inherited.add(entry.type);
    }
  }
  return [...inherited];
}

function cachedCatalogModel(ctx: CliContext, name: string): string | undefined {
  try {
    const cache = ctx.paths?.cache;
    if (!cache) return undefined;
    const file = ctx.runtime.path.join(cache, 'models', `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
    if (ctx.runtime.fs.statKind(file) !== 'file') return undefined;
    const cached = JSON.parse(ctx.runtime.fs.readText(file)) as unknown;
    if (Array.isArray(cached)) return cached.find((id): id is string => typeof id === 'string');
    if (cached && typeof cached === 'object' && Array.isArray((cached as { ids?: unknown }).ids)) {
      return (cached as { ids: unknown[] }).ids.find((id): id is string => typeof id === 'string');
    }
  } catch {
    /* no cache */
  }
  return undefined;
}

function probeModel(ctx: CliContext, cfg: Config, name: string, format: FormatType, override?: string): string {
  if (override?.trim()) return override.trim();
  const upstream = cfg.upstreams[name];
  if (upstream?.default_model) return upstream.default_model;
  return cachedCatalogModel(ctx, name) ?? DEFAULT_PROBE_MODELS[format];
}

async function sendProbe(
  ctx: CliContext,
  cfg: Config,
  request: { url: string; headers: Record<string, string>; body: Record<string, unknown> },
) {
  const init = {
    method: 'POST',
    headers: request.headers,
    body: JSON.stringify(request.body),
    signal: AbortSignal.timeout(15_000),
  };
  const egressSeq = (cfg.egress ?? 'direct')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const sequence = egressSeq.length > 0 ? egressSeq : ['direct'];
  let lastError: unknown;
  for (const egress of sequence) {
    try {
      if (egress !== 'direct' && ctx.runtime.network.fetchViaProxy) {
        return await ctx.runtime.network.fetchViaProxy(request.url, init, egress);
      }
      return await ctx.runtime.network.fetch(request.url, init);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('probe fetch failed');
}

/** Send a real minimal completion in one format and persist the verdict on the upstream. */
export async function probeUpstreamFormat(
  ctx: CliContext,
  name: string,
  rawFormat: string,
  modelOverride?: string,
): Promise<ProbeOutcome> {
  const format = parseFormat(rawFormat);
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const cfg = store.read();
  const upstream = cfg.upstreams[name];
  if (!upstream) throw new ControlError(`provider '${name}' not found`);
  const model = probeModel(ctx, cfg, name, format, modelOverride);
  const request = formatProbeRequest(upstream, format, model, cfg);
  let status: number | null = null;
  let body = '';
  let contentType = '';
  let failure: string | undefined;
  try {
    const res = await sendProbe(ctx, cfg, request);
    status = res.status;
    contentType = res.headers.get('content-type') ?? '';
    body = await res.text();
  } catch (e) {
    failure = String((e as Error).message);
  }
  const verdict = failure
    ? { ok: false, status: null, error: failure }
    : formatProbeVerdict(format, status ?? 0, body, contentType);
  const probe = verdict.ok ? 'passed' : 'failed';
  const accessor = createUpstreamAccessor(
    {
      read: () => {
        const current = store.read();
        return { upstreams: current.upstreams, defaults: current.defaults };
      },
      update: (mutator) => {
        store.update((draft) => {
          const sub = { upstreams: draft.upstreams, defaults: draft.defaults };
          mutator(sub);
          draft.upstreams = sub.upstreams;
          draft.defaults = sub.defaults;
        });
      },
    },
    ctx.runtime,
    'cli',
  );
  const current = (accessor.get(name)?.cfg.formats ?? []).filter((f) => f.type !== format);
  const next: FormatEntry[] = [...current, { type: format, probe }];
  accessor.update(name, { formats: next });
  return { upstream: name, format, probe, status: verdict.status, error: verdict.error, model };
}

/**
 * Re-probe every upstream format whose verdict is stale (`untested` or `failed`).
 * Passed formats are kept as-is; results are persisted in one config write.
 */
export async function probeUpstreamsForRefresh(ctx: CliContext): Promise<ProbeOutcome[]> {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const cfg = store.read();
  const targets: Array<{ upstream: string; format: FormatType; model: string }> = [];
  for (const [name, upstream] of Object.entries(cfg.upstreams)) {
    if (upstream.enabled === false) continue;
    const formats = upstream.formats ?? [];
    if (formats.length === 0) {
      const format = nativeFormatForType(upstream.type ?? 'openai-compatible');
      targets.push({ upstream: name, format, model: probeModel(ctx, cfg, name, format) });
      continue;
    }
    for (const entry of formats) {
      if (entry.probe !== 'passed') {
        targets.push({ upstream: name, format: entry.type, model: probeModel(ctx, cfg, name, entry.type) });
      }
    }
  }
  const outcomes: ProbeOutcome[] = [];
  for (const target of targets) {
    const upstream = cfg.upstreams[target.upstream];
    if (!upstream) continue;
    const request = formatProbeRequest(upstream, target.format, target.model, cfg);
    let status: number | null = null;
    let body = '';
    let contentType = '';
    let failure: string | undefined;
    try {
      const res = await sendProbe(ctx, cfg, request);
      status = res.status;
      contentType = res.headers.get('content-type') ?? '';
      body = await res.text();
    } catch (e) {
      failure = String((e as Error).message);
    }
    const verdict = failure
      ? { ok: false, status: null, error: failure }
      : formatProbeVerdict(target.format, status ?? 0, body, contentType);
    outcomes.push({
      upstream: target.upstream,
      format: target.format,
      probe: verdict.ok ? 'passed' : 'failed',
      status: verdict.status,
      error: verdict.error,
      model: target.model,
    });
  }
  if (outcomes.length) {
    store.update((draft) => {
      for (const outcome of outcomes) {
        const upstream = draft.upstreams[outcome.upstream];
        if (!upstream) continue;
        const formats = upstream.formats ?? [];
        const entry = formats.find((f) => f.type === outcome.format);
        if (entry) entry.probe = outcome.probe;
        else formats.push({ type: outcome.format, probe: outcome.probe });
        upstream.formats = formats;
      }
    });
    for (const outcome of outcomes) {
      appendAudit(ctx.runtime, {
        actor: 'cli',
        event: 'upstream.updated',
        name: outcome.upstream,
        detail: `probe ${outcome.format}:${outcome.probe}`,
      });
    }
  }
  return outcomes;
}
