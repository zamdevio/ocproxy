import {
  UPSTREAM_TYPES,
  type UpstreamAccessor,
  UpstreamError,
  type UpstreamFlags,
  type UpstreamHealth,
  type UpstreamType,
  type UpstreamView,
  createConfigStore,
  createUpstreamAccessor,
  redactConfig,
  upstreamIdFromName,
} from '@ocproxy/core';
import { getUpstreamAdapter } from '@ocproxy/proxy';
import { ControlError } from '../control';
import type { FormatEntry } from '../control/translation';
import type { CliContext } from '../types';

/**
 * Provider operations shared by `ocproxy provider` / `policy provider` and the
 * dashboard API. Every write goes through the core upstream accessor; nothing
 * here prints or exits. Credentials never leave in a view.
 */

type Actor = 'cli' | 'dashboard';

export interface UpstreamInfo {
  name: string;
  /** Lowercase alphanumeric model-prefix id. */
  id: string;
  type: UpstreamType;
  base_url: string | null;
  enabled: boolean;
  builtin: boolean;
  default: boolean;
  context_window: number | null;
  session_mode: 'auto' | 'static' | 'off';
  has_api_key: boolean;
  has_session: boolean;
  /** Header names with values; secret-looking values read `***`. */
  headers: Record<string, string>;
  rpm: number | null;
  concurrency: number | null;
  formats: FormatEntry[];
  default_model: string | null;
  catalog_url: string | null;
}

function accessorFor(ctx: CliContext, actor: Actor): UpstreamAccessor {
  return createUpstreamAccessor(createConfigStore(ctx.configFile, ctx.runtime), ctx.runtime, actor);
}

function guard<T>(work: () => T): T {
  try {
    return work();
  } catch (e) {
    if (e instanceof UpstreamError) throw new ControlError(e.message);
    throw e;
  }
}

function defaultName(ctx: CliContext): string | null {
  return createConfigStore(ctx.configFile, ctx.runtime).read().defaults?.upstream ?? null;
}

function infoOf(view: UpstreamView, defaultUpstream: string | null): UpstreamInfo {
  const cfg = view.cfg;
  const masked = redactConfig({ upstreams: { x: { headers: cfg.headers ?? {} } } }) as {
    upstreams: { x: { headers: Record<string, string> } };
  };
  return {
    name: view.name,
    id: view.cfg.id ?? upstreamIdFromName(view.name),
    type: view.type,
    base_url: view.baseUrl,
    enabled: view.enabled,
    builtin: view.builtin,
    default: defaultUpstream === view.name,
    context_window: view.contextWindow,
    session_mode: cfg.session_mode ?? (cfg.type === 'opencode-go' || cfg.type === 'opencode-console' ? 'auto' : 'off'),
    has_api_key: Boolean(cfg.api_key),
    has_session: Boolean(cfg.session),
    headers: masked.upstreams.x.headers,
    rpm: cfg.rate_limit?.requests_per_minute ?? null,
    concurrency: cfg.concurrency ?? null,
    formats: (cfg.formats ?? []).map((f) => ({
      type: f.type,
      probe: f.probe,
      ...(f.base_url ? { base_url: f.base_url } : {}),
    })),
    default_model: cfg.default_model ?? null,
    catalog_url: cfg.catalog_url ?? null,
  };
}

export function listUpstreams(ctx: CliContext): UpstreamInfo[] {
  const fallback = defaultName(ctx);
  return accessorFor(ctx, 'cli')
    .list()
    .map((view) => infoOf(view, fallback));
}

export function getUpstream(ctx: CliContext, name: string): UpstreamInfo {
  const view = accessorFor(ctx, 'cli').get(name);
  if (!view) throw new ControlError(`provider '${name}' not found`);
  return infoOf(view, defaultName(ctx));
}

/** Accept the Gemini wire-format name as an alias for the `google` adapter type. */
const TYPE_ALIASES: Record<string, UpstreamType> = { gemini: 'google' };

export function upstreamType(raw: string): UpstreamType {
  const alias = TYPE_ALIASES[raw] ?? (raw as UpstreamType);
  if (!(UPSTREAM_TYPES as readonly string[]).includes(alias)) {
    throw new ControlError(`type must be one of: ${UPSTREAM_TYPES.join(', ')} (format 'gemini' maps to type 'google')`);
  }
  if (alias === 'opencode-free') {
    throw new ControlError("'opencode-free' is built in: it cannot be created, only enabled or disabled");
  }
  return alias;
}

export function addUpstream(ctx: CliContext, name: string, flags: UpstreamFlags, actor: Actor): UpstreamInfo {
  guard(() => accessorFor(ctx, actor).create(name, flags, actor));
  return getUpstream(ctx, name);
}

export function updateUpstream(
  ctx: CliContext,
  name: string,
  flags: UpstreamFlags,
  actor: Actor,
): { before: UpstreamInfo; after: UpstreamInfo } {
  const before = getUpstream(ctx, name);
  if (flags.formats) {
    for (const entry of flags.formats) {
      if (entry.probe !== 'passed') continue;
      const stored = before.formats.find((format) => format.type === entry.type);
      if (stored?.probe !== 'passed') {
        throw new ControlError(
          `format '${entry.type}' cannot be marked passed without a probe; run ocproxy provider probe ${name} --format ${entry.type}`,
        );
      }
    }
  }
  guard(() => accessorFor(ctx, actor).update(name, flags));
  return { before, after: getUpstream(ctx, name) };
}

export function removeUpstream(ctx: CliContext, name: string, actor: Actor): void {
  guard(() => accessorFor(ctx, actor).remove(name));
}

export function setUpstreamEnabled(ctx: CliContext, name: string, enabled: boolean, actor: Actor): UpstreamInfo {
  guard(() => accessorFor(ctx, actor).setEnabled(name, enabled));
  return getUpstream(ctx, name);
}

/** Sets the default upstream; returns the one it replaced. */
export function setDefaultUpstream(ctx: CliContext, name: string, actor: Actor): string | null {
  const previous = defaultName(ctx);
  guard(() => accessorFor(ctx, actor).setDefault(name));
  return previous;
}

/** Clears the default upstream; returns the one it cleared, if any. */
export function clearDefaultUpstream(ctx: CliContext, actor: Actor): string | null {
  return guard(() => accessorFor(ctx, actor).clearDefault());
}

/** Probes the upstream's models endpoint with its own credentials. */
export async function testUpstream(ctx: CliContext, name: string): Promise<UpstreamHealth> {
  const accessor = accessorFor(ctx, 'cli');
  const view = accessor.get(name);
  if (!view) throw new ControlError(`provider '${name}' not found`);
  const config = createConfigStore(ctx.configFile, ctx.runtime).read();
  const adapter = getUpstreamAdapter(view.type);
  const adapterCtx = { cfg: view.cfg, config, protocol: 'openai', incomingPath: '', now: ctx.runtime.system.now() };
  const endpoint = adapter.modelsUrl(adapterCtx);
  if (!endpoint) throw new ControlError('this provider has no models endpoint');
  return accessor.health(name, async () => {
    const started = ctx.runtime.system.now();
    const init = {
      headers: { ...adapter.modelsHeaders(adapterCtx), ...(view.cfg.headers ?? {}) },
      signal: AbortSignal.timeout(15_000),
    };
    const egressSeq = (config.egress ?? 'direct')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const sequence = egressSeq.length > 0 ? egressSeq : ['direct'];
    let lastError: unknown;
    try {
      let res: Response | undefined;
      for (const egress of sequence) {
        try {
          res =
            egress !== 'direct' && ctx.runtime.network.fetchViaProxy
              ? await ctx.runtime.network.fetchViaProxy(endpoint, init, egress)
              : await ctx.runtime.network.fetch(endpoint, init);
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (!res) throw lastError instanceof Error ? lastError : new Error('provider test fetch failed');
      const ms = ctx.runtime.system.now() - started;
      return { ok: res.ok, status: res.status, ms, error: res.ok ? undefined : `HTTP ${res.status}` };
    } catch (e) {
      return { ok: false, status: null, ms: ctx.runtime.system.now() - started, error: String((e as Error).message) };
    }
  });
}
