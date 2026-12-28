import { appendAudit, upstreamDetail } from './audit';
import {
  type UpstreamConfig,
  UpstreamSchema,
  builtinDefaults,
  isBuiltinUpstream,
  stripBuiltinDefaultFields,
} from './config';
import type { RuntimeAdapters } from './runtime/contracts';

/**
 * One typed accessor for upstreams. Commands and the dashboard API go through
 * this instead of hand-editing raw upstream JSON: built-in rules (cannot
 * remove, cannot add over, never a default), base-URL normalization, duplicate
 * detection, and a cached health result per upstream live here.
 */

export type UpstreamType = UpstreamConfig['type'];

/** Every upstream type the config accepts. */
export const UPSTREAM_TYPES: readonly UpstreamType[] = UpstreamSchema.shape.type.options;

function assertType(type: string | undefined): void {
  if (type !== undefined && !(UPSTREAM_TYPES as readonly string[]).includes(type)) {
    throw new UpstreamError(`type must be one of ${UPSTREAM_TYPES.join(', ')}`);
  }
}

export interface UpstreamFlags {
  type?: UpstreamType;
  baseUrl?: string;
  apiKey?: string;
  session?: string;
  requiresSession?: boolean;
  contextWindow?: number;
  requestsPerMinute?: number;
  concurrency?: number;
  weight?: number;
  headers?: Record<string, string>;
}

export interface UpstreamView {
  name: string;
  type: UpstreamType;
  /** Normalized (no trailing slash) base URL, or null when unset. */
  baseUrl: string | null;
  enabled: boolean;
  builtin: boolean;
  contextWindow: number | null;
  requiresCredential: boolean;
  cfg: UpstreamConfig;
}

export interface UpstreamHealth {
  ok: boolean;
  status: number | null;
  ms: number | null;
  checkedAt: number;
  error?: string;
}

export const UPSTREAM_HEALTH_TTL_MS = 60_000;

export class UpstreamError extends Error {}

export interface UpstreamDraft {
  upstreams: Record<string, UpstreamConfig>;
  defaults?: { upstream?: string };
}

export interface UpstreamStore {
  read(): UpstreamDraft;
  update(mutator: (draft: UpstreamDraft) => void): void;
}

export interface UpstreamMutations {
  create(name: string, flags: UpstreamFlags): void;
  update(name: string, flags: UpstreamFlags): void;
  remove(name: string): void;
  setEnabled(name: string, enabled: boolean): void;
  setDefault(name: string): void;
  clearDefault(name: string): void;
}

export interface UpstreamAccessor extends UpstreamMutations {
  list(): UpstreamView[];
  names(): string[];
  get(name: string): UpstreamView | null;
  /** Normalized base URL (trailing slash stripped, http(s) required). */
  normalizeBaseUrl(raw: string | undefined): string | null;
  /** Cached-if-fresh health result; `probe` only runs on a cold cache. */
  health(name: string, probe: () => Promise<Omit<UpstreamHealth, 'checkedAt'>>): Promise<UpstreamHealth>;
  cachedHealth(name: string): UpstreamHealth | null;
}

/** The free lane is second-class: never a default upstream. */
const NEVER_DEFAULT = new Set<string>(['opencode-free']);
/** Upstreams that work without a credential. */
const CREDENTIAL_FREE = new Set<string>(['opencode-free']);

function normalizeBaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(trimmed)) throw new UpstreamError(`base URL must be http(s): ${raw}`);
  return trimmed;
}

export function createUpstreamAccessor(
  store: UpstreamStore,
  runtime: RuntimeAdapters,
  actor: 'cli' | 'dashboard' = 'cli',
): UpstreamAccessor {
  const healthCache = new Map<string, UpstreamHealth>();

  const viewOf = (name: string, cfg: UpstreamConfig): UpstreamView => ({
    name,
    type: cfg.type,
    baseUrl: normalizeBaseUrl(cfg.base_url),
    enabled: cfg.enabled !== false,
    builtin: isBuiltinUpstream(name),
    contextWindow: cfg.context_window ?? null,
    requiresCredential: !CREDENTIAL_FREE.has(cfg.type),
    cfg,
  });

  const readAll = (): Record<string, UpstreamConfig> => store.read().upstreams;

  const assertKnown = (name: string): void => {
    if (!readAll()[name]) throw new UpstreamError(`upstream '${name}' not found`);
  };

  const findDuplicate = (name: string, baseUrl: string | null): string | null => {
    if (!baseUrl) return null;
    for (const [other, cfg] of Object.entries(readAll())) {
      if (other === name) continue;
      if (normalizeBaseUrl(cfg.base_url) === baseUrl) return other;
    }
    return null;
  };

  const applyFlags = (target: UpstreamConfig, flags: UpstreamFlags): void => {
    if (flags.type !== undefined) {
      if (target.type !== flags.type) {
        throw new UpstreamError(`type mismatch: '${target.type}' cannot become '${flags.type}'`);
      }
    }
    if (flags.baseUrl !== undefined) target.base_url = normalizeBaseUrl(flags.baseUrl) ?? undefined;
    if (flags.apiKey !== undefined) target.api_key = flags.apiKey;
    if (flags.session !== undefined) target.session = flags.session;
    if (flags.requiresSession !== undefined) target.requires_session = flags.requiresSession;
    if (flags.contextWindow !== undefined) target.context_window = flags.contextWindow;
    if (flags.requestsPerMinute !== undefined)
      target.rate_limit = { ...target.rate_limit, requests_per_minute: flags.requestsPerMinute };
    if (flags.concurrency !== undefined) target.concurrency = flags.concurrency;
    if (flags.weight !== undefined) target.weight = flags.weight;
    if (flags.headers !== undefined) target.headers = flags.headers;
  };

  return {
    list() {
      return Object.entries(readAll()).map(([name, cfg]) => viewOf(name, cfg));
    },
    names() {
      return Object.keys(readAll());
    },
    get(name) {
      const cfg = readAll()[name];
      return cfg ? viewOf(name, cfg) : null;
    },
    normalizeBaseUrl(raw) {
      return normalizeBaseUrl(raw);
    },
    async health(name, probe) {
      assertKnown(name);
      const cached = healthCache.get(name);
      if (cached && runtime.system.now() - cached.checkedAt < UPSTREAM_HEALTH_TTL_MS) return cached;
      const result = await probe();
      const entry: UpstreamHealth = { ...result, checkedAt: runtime.system.now() };
      healthCache.set(name, entry);
      return entry;
    },
    cachedHealth(name) {
      return healthCache.get(name) ?? null;
    },
    create(name, flags) {
      if (!name) throw new UpstreamError('a name is required');
      assertType(flags.type);
      if (isBuiltinUpstream(name)) {
        throw new UpstreamError(`'${name}' is built in and always present; override it with an update instead`);
      }
      if (readAll()[name]) throw new UpstreamError(`upstream '${name}' already exists`);
      const baseUrl = normalizeBaseUrl(flags.baseUrl);
      const duplicate = findDuplicate(name, baseUrl);
      if (duplicate) throw new UpstreamError(`base URL already used by upstream '${duplicate}'`);
      if (!flags.type && !baseUrl) {
        throw new UpstreamError('openai-compatible upstreams need a --base-url (or pass --type)');
      }
      let created: UpstreamConfig | null = null;
      store.update((draft) => {
        draft.upstreams[name] = { type: flags.type ?? 'openai-compatible' };
        applyFlags(draft.upstreams[name] as UpstreamConfig, flags);
        created = draft.upstreams[name];
      });
      appendAudit(runtime, {
        actor,
        event: 'upstream.created',
        name,
        detail: created ? upstreamDetail(created) : undefined,
      });
    },
    update(name, flags) {
      assertKnown(name);
      assertType(flags.type);
      const defaults = builtinDefaults(name);
      if (defaults && flags.type !== undefined && flags.type !== defaults.type) {
        throw new UpstreamError(`upstream '${name}' is built in as type '${defaults.type}'; the type cannot change`);
      }
      const baseUrl = normalizeBaseUrl(flags.baseUrl);
      const duplicate = findDuplicate(name, baseUrl);
      if (duplicate) throw new UpstreamError(`base URL already used by upstream '${duplicate}'`);
      let updated: UpstreamConfig | null = null;
      if (defaults) {
        // Built-ins persist only the user delta; compiled defaults stay in code.
        store.update((draft) => {
          const existing = draft.upstreams[name] ?? { type: defaults.type };
          const delta = stripBuiltinDefaultFields(name, existing);
          applyFlags(delta, flags);
          draft.upstreams[name] = delta;
          updated = delta;
        });
      } else {
        store.update((draft) => {
          const existing = draft.upstreams[name];
          if (existing) applyFlags(existing, flags);
          updated = existing ?? null;
        });
      }
      appendAudit(runtime, {
        actor,
        event: 'upstream.updated',
        name,
        detail: updated ? upstreamDetail(updated) : undefined,
      });
    },
    remove(name) {
      if (isBuiltinUpstream(name)) {
        throw new UpstreamError(`'${name}' is built in and cannot be removed; disable it instead`);
      }
      assertKnown(name);
      store.update((draft) => {
        delete draft.upstreams[name];
        if (draft.defaults?.upstream === name && draft.defaults) draft.defaults.upstream = undefined;
      });
      appendAudit(runtime, { actor, event: 'upstream.removed', name });
    },
    setEnabled(name, enabled) {
      assertKnown(name);
      if (builtinDefaults(name)) {
        store.update((draft) => {
          const existing = draft.upstreams[name] ?? { type: builtinDefaults(name)?.type ?? 'openai-compatible' };
          const delta = stripBuiltinDefaultFields(name, existing);
          delta.enabled = enabled;
          draft.upstreams[name] = delta;
        });
      } else {
        store.update((draft) => {
          const existing = draft.upstreams[name];
          if (existing) existing.enabled = enabled;
        });
      }
      appendAudit(runtime, {
        actor,
        event: enabled ? 'upstream.enabled' : 'upstream.disabled',
        name,
      });
    },
    setDefault(name) {
      assertKnown(name);
      if (NEVER_DEFAULT.has(name)) {
        throw new UpstreamError(`'${name}' is never a default; point clients at it explicitly`);
      }
      store.update((draft) => {
        draft.defaults = { ...draft.defaults, upstream: name };
      });
      appendAudit(runtime, { actor, event: 'upstream.default', name });
    },
    clearDefault(name) {
      store.update((draft) => {
        if (draft.defaults?.upstream === name && draft.defaults) draft.defaults.upstream = undefined;
      });
    },
  };
}
