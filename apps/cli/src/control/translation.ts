import { type Config, type FormatType, createConfigStore, createUpstreamAccessor } from '@ocproxy/core';
import { formatProbeRequest, formatProbeVerdict } from '@ocproxy/proxy';
import { ControlError } from '.';
import type { CliContext } from '../types';

/**
 * Shared two-mode translation control for the CLI and dashboard API. No
 * printing or process exit; callers map ControlError to their output shape.
 */

export const FORMATS: readonly FormatType[] = ['openai', 'anthropic', 'gemini'];
export const DEFAULT_PROBE_MODEL = 'gemini-2.5-flash';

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

function catalogModel(cfg: Config, upstreamName: string): string | undefined {
  const models = (cfg as unknown as { catalog?: { models?: Array<{ id?: string; upstream?: string }> } }).catalog;
  const entries = Array.isArray(models?.models) ? models?.models : [];
  return entries.find((m) => m.upstream === upstreamName && typeof m.id === 'string')?.id;
}

function probeModel(cfg: Config, name: string, override?: string): string {
  if (override?.trim()) return override.trim();
  const upstream = cfg.upstreams[name];
  if (upstream?.default_model) return upstream.default_model;
  return catalogModel(cfg, name) ?? DEFAULT_PROBE_MODEL;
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
  const model = probeModel(cfg, name, modelOverride);
  const request = formatProbeRequest(upstream, format, model);
  const started = ctx.runtime.system.now();
  let status: number | null = null;
  let body = '';
  let contentType = '';
  let failure: string | undefined;
  try {
    const res = await ctx.runtime.network.fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(15_000),
    });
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
    for (const entry of upstream.formats ?? []) {
      if (entry.probe !== 'passed') targets.push({ upstream: name, format: entry.type, model: probeModel(cfg, name) });
    }
  }
  const outcomes: ProbeOutcome[] = [];
  for (const target of targets) {
    const upstream = cfg.upstreams[target.upstream];
    if (!upstream) continue;
    const request = formatProbeRequest(upstream, target.format, target.model);
    let status: number | null = null;
    let body = '';
    let contentType = '';
    let failure: string | undefined;
    try {
      const res = await ctx.runtime.network.fetch(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(request.body),
        signal: AbortSignal.timeout(15_000),
      });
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
        const formats = draft.upstreams[outcome.upstream]?.formats;
        if (!formats) continue;
        const entry = formats.find((f) => f.type === outcome.format);
        if (entry) entry.probe = outcome.probe;
      }
    });
  }
  return outcomes;
}
