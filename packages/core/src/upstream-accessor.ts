import { appendAudit, upstreamDetail } from './audit';
import {
  FORMAT_TYPES,
  type FormatType,
  type ProbeState,
  type SessionMode,
  UPSTREAM_ID_RE,
  type UpstreamConfig,
  UpstreamSchema,
  builtinDefaults,
  isBuiltinUpstream,
  stripBuiltinDefaultFields,
} from './config';
import { upstreamIdFromName } from './migrations';
import type { RuntimeAdapters } from './runtime/contracts';

/**
 * One typed accessor for upstreams. Commands and the dashboard API go through
 * this instead of hand-editing raw upstream JSON: built-in rules (cannot
 * remove, cannot add over, never a default), base-URL normalization, duplicate
 * normalization, and a cached health result per upstream live here.
 */

export type UpstreamType = UpstreamConfig['type'];

/** Every upstream type the config accepts. */
export const UPSTREAM_TYPES: readonly UpstreamType[] = UpstreamSchema.shape.type.options;

function assertType(type: string | undefined): void {
  if (type !== undefined && !(UPSTREAM_TYPES as readonly string[]).includes(type)) {
    throw new UpstreamError(`type must be one of ${UPSTREAM_TYPES.join(', ')}`);
  }
}

/**
 * Fields to change. `undefined` leaves a field alone; `null` clears it (a
 * cleared base URL falls back to the adapter default). `headers` replaces the
 * whole set; a value equal to `KEEP_SECRET` keeps the stored value for that
 * header, so a masked read can be edited and saved back.
 */
export interface UpstreamCreateFlags extends UpstreamFlags {
  /** On create, declared probe verdicts are passed through; edits require a real probe. */
  formats?: UpstreamFlags['formats'];
}

export interface UpstreamFlags {
  id?: string;
  type?: UpstreamType;
  baseUrl?: string | null;
  apiKey?: string | null;
  session?: string | null;
  sessionMode?: SessionMode;
  contextWindow?: number | null;
  requestsPerMinute?: number | null;
  concurrency?: number | null;
  headers?: Record<string, string> | null;
  formats?: Array<{
    type: 'openai' | 'anthropic' | 'gemini';
    probe: 'untested' | 'passed' | 'failed';
    /** Per-format endpoint override; absent = keep stored, '' = clear. */
    base_url?: string | null;
  }> | null;
  defaultModel?: string | null;
  catalogUrl?: string | null;
}

/** The mask `redactConfig` writes; sent back unchanged it means "keep". */
const KEEP_SECRET = '***';

export interface UpstreamView {
  name: string;
  /** Lowercase alphanumeric prefix used as `id:model` to disambiguate shared model names. */
  id: string;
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
  create(name: string, flags: UpstreamFlags, actor?: 'cli' | 'dashboard'): void;
  update(name: string, flags: UpstreamFlags): void;
  remove(name: string): void;
  setEnabled(name: string, enabled: boolean): void;
  setDefault(name: string): void;
  /** Clears the default upstream; returns the one that was cleared, if any. */
  clearDefault(): string | null;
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
  /** Persist a real format-probe verdict. Updates cannot invent `passed`. */
  recordFormatProbe(name: string, format: FormatType, probe: ProbeState): void;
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

function checkWhole(label: string, value: number | null | undefined): void {
  if (value === undefined || value === null) return;
  if (!Number.isInteger(value) || value <= 0) throw new UpstreamError(`${label} must be a whole number above 0`);
}

function checkFlags(flags: UpstreamFlags): void {
  if (flags.id !== undefined && !UPSTREAM_ID_RE.test(flags.id)) {
    throw new UpstreamError('provider id must be lowercase letters and digits only');
  }
  if (flags.sessionMode !== undefined && !['auto', 'static', 'off'].includes(flags.sessionMode)) {
    throw new UpstreamError('session_mode must be one of: auto, static, off');
  }
  checkWhole('context window', flags.contextWindow);
  checkWhole('rpm', flags.requestsPerMinute);
  checkWhole('concurrency', flags.concurrency);
  for (const [header, value] of Object.entries(flags.headers ?? {})) {
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(header)) throw new UpstreamError(`invalid header name: ${header}`);
    if (/[\r\n]/.test(value)) throw new UpstreamError(`header ${header} has a line break in its value`);
  }
}

/** What an update changed, for the audit log. Secrets read as set/cleared only. */
function changeDetail(flags: UpstreamFlags): string {
  const secret = (value: string | null) => (value ? 'replaced' : 'cleared');
  const plain = (value: unknown) => (value === null ? 'none' : String(value));
  const parts: string[] = [];
  if (flags.id !== undefined) parts.push(`id=${flags.id}`);
  if (flags.baseUrl !== undefined) parts.push(`base_url=${flags.baseUrl === null ? 'default' : flags.baseUrl}`);
  if (flags.apiKey !== undefined) parts.push(`api_key=${secret(flags.apiKey)}`);
  if (flags.session !== undefined) parts.push(`session=${secret(flags.session)}`);
  if (flags.sessionMode !== undefined) parts.push(`session_mode=${flags.sessionMode}`);
  if (flags.contextWindow !== undefined) parts.push(`context_window=${plain(flags.contextWindow)}`);
  if (flags.requestsPerMinute !== undefined) parts.push(`rpm=${plain(flags.requestsPerMinute)}`);
  if (flags.concurrency !== undefined) parts.push(`concurrency=${plain(flags.concurrency)}`);
  if (flags.headers !== undefined) parts.push(`headers=${Object.keys(flags.headers ?? {}).join(',') || 'none'}`);
  if (flags.formats !== undefined) {
    parts.push(`formats=${(flags.formats ?? []).map((f) => `${f.type}:${f.probe}`).join(',') || 'none'}`);
  }
  if (flags.defaultModel !== undefined) parts.push(`default_model=${plain(flags.defaultModel)}`);
  if (flags.catalogUrl !== undefined) parts.push(`catalog_url=${plain(flags.catalogUrl)}`);
  return parts.join(' ');
}

export function createUpstreamAccessor(
  store: UpstreamStore,
  runtime: RuntimeAdapters,
  actor: 'cli' | 'dashboard' = 'cli',
): UpstreamAccessor {
  const healthCache = new Map<string, UpstreamHealth>();

  const viewOf = (name: string, cfg: UpstreamConfig): UpstreamView => ({
    name,
    id: cfg.id ?? upstreamIdFromName(name),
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
    if (!readAll()[name]) throw new UpstreamError(`provider '${name}' not found`);
  };

  const applyFlags = (target: UpstreamConfig, flags: UpstreamFlags): void => {
    if (flags.id !== undefined) target.id = flags.id;
    if (flags.type !== undefined) {
      if (target.type !== flags.type) {
        throw new UpstreamError(`type mismatch: '${target.type}' cannot become '${flags.type}'`);
      }
    }
    if (flags.baseUrl !== undefined) target.base_url = normalizeBaseUrl(flags.baseUrl ?? undefined) ?? undefined;
    if (flags.apiKey !== undefined) target.api_key = flags.apiKey || undefined;
    if (flags.session !== undefined) target.session = flags.session || undefined;
    if (flags.sessionMode !== undefined) target.session_mode = flags.sessionMode;
    if (flags.contextWindow !== undefined) target.context_window = flags.contextWindow ?? undefined;
    if (flags.requestsPerMinute !== undefined) {
      const rest = { ...target.rate_limit, requests_per_minute: flags.requestsPerMinute ?? undefined };
      target.rate_limit = Object.values(rest).some((value) => value !== undefined) ? rest : undefined;
    }
    if (flags.concurrency !== undefined) target.concurrency = flags.concurrency ?? undefined;
    if (flags.headers !== undefined) {
      const next: Record<string, string> = {};
      for (const [header, value] of Object.entries(flags.headers ?? {})) {
        const kept = value === KEEP_SECRET ? target.headers?.[header] : value;
        if (kept !== undefined) next[header] = kept;
      }
      target.headers = Object.keys(next).length ? next : undefined;
    }
    if (flags.defaultModel !== undefined) target.default_model = flags.defaultModel || undefined;
    if (flags.catalogUrl !== undefined) {
      if (flags.catalogUrl === null || flags.catalogUrl === '') target.catalog_url = undefined;
      else {
        try {
          const parsed = new URL(flags.catalogUrl);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new UpstreamError('catalog URL must be http or https');
          }
        } catch (error) {
          if (error instanceof UpstreamError) throw error;
          throw new UpstreamError('catalog URL must be a URL');
        }
        target.catalog_url = flags.catalogUrl;
      }
    }
    if (flags.formats !== undefined) {
      if (flags.formats === null) {
        target.formats = undefined;
      } else {
        const previous = new Map((target.formats ?? []).map((entry) => [entry.type, entry]));
        const seen = new Set<string>();
        const next: NonNullable<UpstreamConfig['formats']> = [];
        for (const entry of flags.formats) {
          if (seen.has(entry.type)) {
            throw new UpstreamError(`duplicate format '${entry.type}'`);
          }
          seen.add(entry.type);
          // Keep a real probe verdict for formats that stay declared. New ones start untested.
          const prior = previous.get(entry.type);
          next.push({
            type: entry.type,
            probe: prior?.probe ?? 'untested',
            // An explicit null drops a stored per-format endpoint; absence keeps it.
            base_url: 'base_url' in entry ? entry.base_url?.trim() || undefined : prior?.base_url,
          });
        }
        target.formats = next.length ? next : undefined;
      }
    }
    // A proven format belongs to the endpoint and credential it was proven with.
    if (flags.baseUrl !== undefined || flags.apiKey !== undefined || flags.type !== undefined) {
      if (target.formats?.length) {
        target.formats = target.formats.map((entry) => ({ ...entry, probe: 'untested' }));
      }
    }
    // Changing a per-format endpoint invalidates that format's probe only.
    const changedFormatUrls = new Set(
      (flags.formats ?? [])
        .filter((entry) => 'base_url' in entry && entry.base_url !== undefined)
        .map((entry) => entry.type),
    );
    if (changedFormatUrls.size > 0 && target.formats?.length) {
      target.formats = target.formats.map((entry) =>
        changedFormatUrls.has(entry.type) ? { ...entry, probe: 'untested' as const } : entry,
      );
    }
    if (flags.baseUrl === null && (target.type === 'openai' || target.type === 'openai-compatible')) {
      throw new UpstreamError('providers without an adapter default need a base URL');
    }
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
    recordFormatProbe(name, format, probe) {
      assertKnown(name);
      if (!(FORMAT_TYPES as readonly string[]).includes(format)) {
        throw new UpstreamError(`format must be one of ${FORMAT_TYPES.join(', ')}`);
      }
      if (!(['untested', 'passed', 'failed'] as const).includes(probe)) {
        throw new UpstreamError('probe must be untested, passed, or failed');
      }
      const write = (target: UpstreamConfig) => {
        const next = (target.formats ?? []).filter((entry) => entry.type !== format);
        next.push({ type: format, probe });
        target.formats = next;
      };
      const defaults = builtinDefaults(name);
      if (defaults) {
        store.update((draft) => {
          const existing = draft.upstreams[name] ?? { type: defaults.type };
          const delta = stripBuiltinDefaultFields(name, existing);
          write(delta);
          draft.upstreams[name] = delta;
        });
      } else {
        store.update((draft) => {
          const existing = draft.upstreams[name];
          if (existing) write(existing);
        });
      }
      appendAudit(runtime, { actor, event: 'upstream.updated', name, detail: `formats=${format}:${probe}` });
    },
    create(name, flags: UpstreamFlags & { allowPassedFormats?: boolean }, actor: 'cli' | 'dashboard' = 'cli') {
      if (!name) throw new UpstreamError('a name is required');
      if (/[\s/]/.test(name)) throw new UpstreamError('provider names cannot contain spaces or /');
      assertType(flags.type);
      checkFlags(flags);
      if (isBuiltinUpstream(name)) {
        throw new UpstreamError(`'${name}' is built in and always present; override it with an update instead`);
      }
      const all = readAll();
      if (all[name]) throw new UpstreamError(`provider '${name}' already exists`);
      const id = flags.id ?? upstreamIdFromName(name);
      if (!UPSTREAM_ID_RE.test(id)) throw new UpstreamError('provider id must be lowercase letters and digits only');
      for (const [otherName, other] of Object.entries(all)) {
        const otherId = other.id ?? upstreamIdFromName(otherName);
        if (otherId === id) throw new UpstreamError(`provider id '${id}' already used by '${otherName}'`);
      }
      const baseUrl = normalizeBaseUrl(flags.baseUrl ?? undefined);
      const chosen = flags.type ?? 'openai-compatible';
      if ((chosen === 'openai' || chosen === 'openai-compatible') && !baseUrl) {
        throw new UpstreamError('providers without an adapter default need a base URL');
      }
      let created: UpstreamConfig | null = null;
      store.update((draft) => {
        draft.upstreams[name] = { id, type: flags.type ?? 'openai-compatible' };
        applyFlags(draft.upstreams[name] as UpstreamConfig, flags);
        // CLI `upstream add --formats` passes `type:probe` through verbatim;
        // dashboard POST and every later update require a real probe for `passed`.
        if (actor === 'cli' && flags.formats?.length && flags.formats.some((f) => f.probe === 'passed')) {
          draft.upstreams[name].formats = flags.formats.map((f) => ({
            type: f.type,
            probe: f.probe,
            ...(f.base_url ? { base_url: f.base_url } : {}),
          }));
        }
        created = draft.upstreams[name];
      });
      appendAudit(runtime, {
        actor,
        event: 'upstream.created',
        name,
        detail: created ? upstreamDetail(created) : undefined,
      });
    },
    update(name, flags: UpstreamFlags) {
      assertKnown(name);
      assertType(flags.type);
      checkFlags(flags);
      if (!Object.values(flags).some((value) => value !== undefined)) {
        throw new UpstreamError('nothing to update');
      }
      if (flags.id !== undefined) {
        for (const [otherName, other] of Object.entries(readAll())) {
          const otherId = other.id ?? upstreamIdFromName(otherName);
          if (otherName !== name && otherId === flags.id) {
            throw new UpstreamError(`provider id '${flags.id}' already used by '${otherName}'`);
          }
        }
      }
      const defaults = builtinDefaults(name);
      if (defaults && flags.type !== undefined && flags.type !== defaults.type) {
        throw new UpstreamError(`provider '${name}' is built in as type '${defaults.type}'; the type cannot change`);
      }
      if (defaults) {
        // Built-ins persist only the user delta; compiled defaults stay in code.
        store.update((draft) => {
          const existing = draft.upstreams[name] ?? { type: defaults.type };
          const delta = stripBuiltinDefaultFields(name, existing);
          applyFlags(delta, flags);
          draft.upstreams[name] = delta;
        });
      } else {
        store.update((draft) => {
          const existing = draft.upstreams[name];
          if (existing) applyFlags(existing, flags);
        });
      }
      appendAudit(runtime, { actor, event: 'upstream.updated', name, detail: changeDetail(flags) });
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
    clearDefault() {
      const previous = store.read().defaults?.upstream ?? null;
      if (!previous) return null;
      store.update((draft) => {
        if (draft.defaults) draft.defaults.upstream = undefined;
      });
      appendAudit(runtime, { actor, event: 'upstream.default', name: previous, detail: 'cleared' });
      return previous;
    },
  };
}
