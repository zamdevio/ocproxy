import type { FormatType } from '@ocproxy/core';
import {
  type ClientConfig,
  type Config,
  type ConfigLoader,
  type RuntimeAdapters,
  type UpstreamConfig,
  collectCorsOrigins,
  createConfigLoader,
  dataPlaneCorsHeaders,
  isExpired,
  parseSince,
  readUsage,
  recordUsage,
  resolvePathSet,
  throttleClientKey,
  touchNodeTokenSeen,
  upstreamIdFromName,
  verifyPreviousToken,
  verifyToken,
} from '@ocproxy/core';
import { audit } from './audit';
import { idsFromCatalogPayload } from './catalog';
import { type ContextStrategy, applyContext } from './context';
import { shouldFailOver } from './failover';
import { aggregateStream } from './free-lane/aggregate';
import {
  TOOL_SHAPES,
  type ToolShape,
  applyToolShape,
  buildFreeBody,
  preferredShape,
  rememberToolShape,
  sanitizeMessages,
} from './free-lane/body';
import { FREE_GATE_REASON, REASON_HEADER, isFreeGateRejection } from './free-lane/gate';
import {
  type MeshCooldownMap,
  listNodeBackendsForModel,
  markMeshInstanceCooldown,
  markMeshNodeUnreachable,
  meshBackendKey,
} from './free-lane/mesh-select';
import { FREE_TEMPLATE } from './free-lane/template';
import { checkUpstreamUrl } from './guards';
import {
  type BaseTrace,
  TEXT_PREVIEW_LIMIT,
  type TraceRecord,
  captureRequestMedia,
  captureUpstreamResponse,
  recordTrace,
  sanitizeHeaders,
} from './inspector';
import { normalizeChatRequest } from './normalize';
import { forwardHeaders } from './probe/forward-headers';
import { isChatEndpoint } from './routing';
import { resolveSession } from './session-affinity';
import { peekFirstSseChunk, wrapTruncatedSse } from './stream-health';
import {
  type FormatSelection,
  decodeRequest,
  encodeRequest,
  estimateRequestTokens,
  passedFormats,
  selectFormat,
  translateError,
  translateResponse,
} from './translate';
import { translateSseStream } from './translate/stream';
import { getUpstreamAdapter } from './upstreams';

/** Pull system prompt + first user message out of a chat body for session affinity. */
function extractConversationHints(json: Record<string, unknown> | null): {
  systemPrompt: string | undefined;
  firstUserMsg: string | undefined;
} {
  if (!json) return { systemPrompt: undefined, firstUserMsg: undefined };
  let systemPrompt: string | undefined;
  const messages = Array.isArray(json.messages) ? (json.messages as Record<string, unknown>[]) : [];
  const contents = Array.isArray(json.contents) ? (json.contents as Record<string, unknown>[]) : [];
  // OpenAI/Anthropic shape: a top-level system or a leading system message.
  if (typeof json.system === 'string') systemPrompt = json.system;
  else if (Array.isArray(json.system)) {
    const text = json.system
      .map((part) => {
        const p = part as Record<string, unknown> | null;
        return p && typeof p.text === 'string' ? p.text : '';
      })
      .filter(Boolean)
      .join('\n');
    if (text) systemPrompt = text;
  }
  for (const m of messages) {
    if (m?.role === 'system' && typeof m.content === 'string' && systemPrompt === undefined) {
      systemPrompt = m.content;
      break;
    }
  }
  // Gemini shape: systemInstruction + contents[].parts[].text.
  if (systemPrompt === undefined && json.systemInstruction && typeof json.systemInstruction === 'object') {
    const parts = (json.systemInstruction as { parts?: unknown }).parts;
    if (Array.isArray(parts)) {
      const text = parts
        .map((part) => {
          const p = part as Record<string, unknown> | null;
          return p && typeof p.text === 'string' ? p.text : '';
        })
        .filter(Boolean)
        .join('\n');
      if (text) systemPrompt = text;
    }
  }
  let firstUserMsg: string | undefined;
  for (const m of messages) {
    if (!m || m.role !== 'user') continue;
    if (typeof m.content === 'string') firstUserMsg = m.content;
    else if (Array.isArray(m.content)) {
      const text = (m.content as Record<string, unknown>[]).find(
        (part) => part.type === 'text' && typeof part.text === 'string',
      );
      if (text && typeof text.text === 'string') firstUserMsg = text.text;
    }
    if (firstUserMsg !== undefined) break;
  }
  if (firstUserMsg === undefined) {
    for (const content of contents) {
      if (!content || content.role === 'model' || content.role === 'system') continue;
      const parts = Array.isArray(content.parts) ? (content.parts as Record<string, unknown>[]) : [];
      const text = parts.find((part) => part && typeof part.text === 'string' && part.thought !== true);
      if (text && typeof text.text === 'string') {
        firstUserMsg = text.text;
        break;
      }
    }
  }
  return { systemPrompt, firstUserMsg };
}

function missingRequiredSession(cfg: UpstreamConfig, req: Request, json?: Record<string, unknown> | null): boolean {
  if (cfg.requires_session !== true) return false;
  if (cfg.session) return false;
  if (req.headers.get('x-opencode-session')) return false;
  if (Object.keys(cfg.headers ?? {}).some((key) => key.toLowerCase() === 'x-opencode-session')) return false;
  if (cfg.type === 'opencode-go' || cfg.type === 'opencode-console') {
    const hints = extractConversationHints(json ?? null);
    if (hints.systemPrompt !== undefined || hints.firstUserMsg !== undefined) return false;
  }
  return true;
}

function errorTextOf(raw: string): string {
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const err = (obj.error ?? obj) as Record<string, unknown>;
    return typeof err.message === 'string' ? err.message : raw.slice(0, 200);
  } catch {
    return raw.slice(0, 200);
  }
}

/** Extract a client credential from any supported client auth variant. */
export function presentedClientToken(req: Request, url: URL): string {
  const auth = req.headers.get('authorization') ?? '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (match?.[1]) return match[1].trim();
  const header = req.headers.get('x-api-key') ?? req.headers.get('x-goog-api-key') ?? '';
  if (header) return header.trim();
  return url.searchParams.get('key')?.trim() ?? '';
}

/** Outbound query string with the client `key` credential removed. */
export function outboundSearch(search: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  params.delete('key');
  const text = params.toString();
  return text ? `?${text}` : '';
}

const authFailures = new Map<string, { count: number; since: number; blockedUntil: number }>();

const MAX_BODY_BYTES = 32 * 1024 * 1024;
const MAX_HEADER_COUNT = 100;
const MAX_HEADER_BYTES = 32 * 1024;

/** Header-count/size cap before anything is forwarded (smuggling surface). */
function headersOverLimit(req: Request): boolean {
  let count = 0;
  let bytes = 0;
  req.headers.forEach((value, key) => {
    count++;
    bytes += key.length + value.length + 4;
  });
  return count > MAX_HEADER_COUNT || bytes > MAX_HEADER_BYTES;
}

export interface ProxyOptions {
  configPath: string;
  runtime: RuntimeAdapters;
  /** Share one hot-reloading loader with the rest of the server. */
  configLoader?: ConfigLoader;
  /** Primary nodes.json for provider-first mesh hops (optional). */
  nodesPath?: string;
}

type ResolvedUpstream = {
  name: string | null;
  cfg: UpstreamConfig | null;
  model: string;
  names?: string[];
};

function sendJson(status: number, obj: unknown): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function findClient(config: Config, token: string, runtime: RuntimeAdapters): (ClientConfig & { name: string }) | null {
  const now = runtime.system.now();
  for (const [name, client] of Object.entries(config.clients)) {
    if (!verifyToken(runtime.crypto, token, client)) continue;
    if (isExpired(now, client.expires_at)) return null;
    return { name, ...client };
  }
  // A rotated-out token keeps working until its grace window closes.
  for (const [name, client] of Object.entries(config.clients)) {
    if (!verifyPreviousToken(runtime.crypto, token, client, now)) continue;
    if (isExpired(now, client.expires_at)) return null;
    return { name, ...client };
  }
  return null;
}

function globMatch(pattern: string, value: string): boolean {
  if (pattern === value) return true;
  if (!pattern.includes('*')) return false;
  const escaped = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped.join('.*')}$`).test(value);
}

function modelPermitted(client: ClientConfig, model: string): boolean {
  const denied = client.denied_models ?? [];
  const allowed = client.allowed_models ?? [];
  if (denied.some((pattern) => globMatch(pattern, model))) return false;
  if (allowed.length > 0 && !allowed.some((pattern) => globMatch(pattern, model))) return false;
  return true;
}

function stripUpstreamAlias(name: string, value?: string): string | undefined {
  if (!value || typeof value !== 'string') return value;
  for (const prefix of [`${name}-`, `${name}/`]) {
    if (value.startsWith(prefix) && value.length > prefix.length) return value.slice(prefix.length);
  }
  return value;
}

function geminiUrlModel(pathname: string): string {
  const match = /\/models\/(.+):(generateContent|streamGenerateContent)(?:$|\?)/.exec(pathname);
  if (!match?.[1]) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function rewriteGeminiModel(path: string, model: string): string {
  return path.replace(
    /\/models\/.+?:(generateContent|streamGenerateContent)/,
    `/models/${encodeURIComponent(model)}:$1`,
  );
}

function providerId(name: string, cfg?: UpstreamConfig): string {
  return cfg?.id ?? upstreamIdFromName(name);
}

function stripProviderPrefix(name: string, cfg: UpstreamConfig | undefined, value?: string): string | undefined {
  const byName = stripUpstreamAlias(name, value);
  if (byName && value && byName !== value) return byName;
  const id = providerId(name, cfg);
  if (id !== name) {
    const byId = stripUpstreamAlias(id, value);
    if (byId && value && byId !== value) return byId;
  }
  return byName;
}

function scopedUpstreamNames(client: ClientConfig): string[] {
  return client.upstreams
    ? Array.isArray(client.upstreams)
      ? client.upstreams
      : [client.upstreams]
    : client.upstream
      ? [client.upstream]
      : [];
}

function policyModel(raw: string, names: string[], upstreams: Config['upstreams'] = {}): string {
  let value = raw;
  if (raw.includes(':')) {
    const index = raw.indexOf(':');
    const prefix = raw.slice(0, index);
    const prefixed = names.some((name) => prefix === name || providerId(name, upstreams[name]) === prefix);
    if (prefixed) value = raw.slice(index + 1);
  }
  for (const name of names) {
    const stripped = stripProviderPrefix(name, upstreams[name], value);
    if (stripped && stripped !== value) return stripped;
  }
  return value;
}

async function readCappedBody(req: Request, max: number): Promise<Uint8Array | null> {
  const declared = Number(req.headers.get('content-length') || '0');
  if (declared > max) return null;
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Truncated text preview of the request body for the inspector. */
function bodyPreview(bytes: Uint8Array): string | undefined {
  if (bytes.length === 0) return undefined;
  const slice = bytes.subarray(0, Math.min(bytes.length, TEXT_PREVIEW_LIMIT));
  const text = new TextDecoder().decode(slice);
  return bytes.length > TEXT_PREVIEW_LIMIT ? `${text}\n… (body truncated)` : text;
}

/**
 * Bodies up to `REPLAY_BODY_LIMIT` are stored whole so inspector replay can
 * JSON.parse them; bigger ones keep the truncated preview with a marker that
 * says the trace is too large to replay.
 */
export const REPLAY_BODY_LIMIT = 256 * 1024;

export function replayRequestBody(bytes: Uint8Array, contentType: string): string | undefined {
  if (bytes.length === 0) return undefined;
  const text = new TextDecoder().decode(bytes);
  if (contentType.includes('json') && bytes.length <= REPLAY_BODY_LIMIT) return text;
  if (contentType.includes('json')) {
    return `${text.slice(0, TEXT_PREVIEW_LIMIT)}\n… (body truncated; over ${Math.round(REPLAY_BODY_LIMIT / 1024)} KB so not replayable)`;
  }
  const slice = bytes.subarray(0, Math.min(bytes.length, TEXT_PREVIEW_LIMIT));
  const preview = new TextDecoder().decode(slice);
  return bytes.length > TEXT_PREVIEW_LIMIT ? `${preview}\n… (body truncated)` : preview;
}

/** Short preview of the last user turn for the inspector (never the tools). */
function lastUserPrompt(json: Record<string, unknown> | null): string | undefined {
  if (json?.messages && Array.isArray(json.messages)) {
    const messages = json.messages as Array<{ role?: unknown; content?: unknown }>;
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (message?.role !== 'user') continue;
      if (typeof message.content === 'string') return message.content.slice(0, 2000);
      if (Array.isArray(message.content)) {
        const text = (message.content as Array<{ type?: string; text?: unknown }>)
          .filter((part) => part?.type === 'text')
          .map((part) => String(part.text ?? ''))
          .join('\n');
        return text.slice(0, 2000) || undefined;
      }
      return undefined;
    }
  }
  const contents = Array.isArray(json?.contents) ? (json.contents as Array<Record<string, unknown>>) : [];
  for (let i = contents.length - 1; i >= 0; i--) {
    const content = contents[i];
    if (content?.role === 'model' || content?.role === 'system') continue;
    const parts = Array.isArray(content?.parts) ? (content.parts as Array<Record<string, unknown>>) : [];
    const text = parts
      .filter((part) => part && part.thought !== true && typeof part.text === 'string')
      .map((part) => String(part.text))
      .join('\n');
    if (text) return text.slice(0, 2000);
  }
  return undefined;
}

function withRelease(body: ReadableStream<Uint8Array> | null, release: () => void): ReadableStream<Uint8Array> | null {
  if (!body) {
    release();
    return null;
  }
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          release();
          return;
        }
        controller.enqueue(value);
      } catch (e) {
        controller.error(e);
        release();
      }
    },
    cancel(reason) {
      reader.cancel(reason).catch(() => {});
      release();
    },
  });
}

export function routeProtocol(pathname: string): { protocol: FormatType; rest: string } | null {
  if (pathname.startsWith('/openai/')) return { protocol: 'openai', rest: pathname.slice('/openai'.length) };
  if (pathname.startsWith('/anthropic/')) return { protocol: 'anthropic', rest: pathname.slice('/anthropic'.length) };
  if (pathname.startsWith('/gemini/')) return { protocol: 'gemini', rest: pathname.slice('/gemini'.length) };
  if (pathname.startsWith('/google/')) return { protocol: 'gemini', rest: pathname.slice('/google'.length) };
  if (pathname.startsWith('/v1/messages')) return { protocol: 'anthropic', rest: pathname };
  if (pathname.startsWith('/v1/')) return { protocol: 'openai', rest: pathname };
  return null;
}

/**
 * `/:upstream/<format>/*` forces an upstream by URL path, e.g.
 * `/opencode-free/v1/chat/completions`. The format segment picks the protocol:
 * a bare version means OpenAI-style paths, otherwise it is the protocol name.
 */
export function routeUpstreamPath(
  pathname: string,
  config: Config,
): { protocol: FormatType; rest: string; upstream: string } | null {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;
  const name = segments[0] as string;
  if (!config.upstreams[name]) return null;
  const rest = `/${segments.slice(1).join('/')}`;
  const second = segments[1] as string;
  if (second === 'v1' && segments[2] === 'messages') {
    return { protocol: 'anthropic', rest, upstream: name };
  }
  if (second === 'v1') return { protocol: 'openai', rest, upstream: name };
  if (second === 'v1beta') return { protocol: 'gemini', rest, upstream: name };
  const inner = routeProtocol(rest);
  if (inner) return { ...inner, upstream: name };
  return null;
}

export function createProxyHandler({ configPath, runtime, configLoader: shared, nodesPath }: ProxyOptions) {
  const { fs, path, system, network } = runtime;
  // Hot reload with a last-good fallback: a bad edit never breaks the proxy.
  const configLoader = shared ?? createConfigLoader(configPath, runtime);
  const instanceId = `ins_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const paths = resolvePathSet(runtime);
  const meshNodesPath = nodesPath ?? path.join(paths.data, 'nodes.json');
  const meshInstanceCooldown: MeshCooldownMap = new Map();
  const rateWindows = new Map<string, number[]>();
  const egressState = new Map<
    string,
    { coolingUntil: number; lastUsed: number; n429: number; ok: number; lastErr: string }
  >();
  const egressCooldownMs = Number(system.env('EGRESS_COOLDOWN_MS') ?? 60_000);
  function eg(url: string) {
    let state = egressState.get(url);
    if (!state) {
      state = { coolingUntil: 0, lastUsed: 0, n429: 0, ok: 0, lastErr: '' };
      egressState.set(url, state);
    }
    return state;
  }
  function egressList(config: Config): string[] {
    return (config.egress ?? 'direct')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }
  function orderEgress(config: Config): string[] {
    const now = system.now();
    return egressList(config)
      .filter((url) => eg(url).coolingUntil <= now)
      .sort((a, b) => eg(a).lastUsed - eg(b).lastUsed);
  }
  const upstreamInflight = new Map<string, number>();
  const upstreamTimeoutMs = Number(system.env('UPSTREAM_TIMEOUT_MS') ?? 15 * 60 * 1000);
  const upstreamSignal = (req: Request): AbortSignal => {
    const timeout = AbortSignal.timeout(upstreamTimeoutMs);
    return typeof AbortSignal.any === 'function' ? AbortSignal.any([req.signal, timeout]) : timeout;
  };
  let requestSeq = 0;
  const nextRequestId = () => `req_${Date.now().toString(36)}_${(++requestSeq).toString(36)}`;

  function rateAllowed(key: string, limit?: number): { ok: boolean; retryAfter: number } {
    if (!limit || limit <= 0) return { ok: true, retryAfter: 0 };
    const now = system.now();
    const arr = rateWindows.get(key) ?? [];
    while (arr.length && now - (arr[0] as number) > 60_000) arr.shift();
    if (arr.length >= limit) {
      rateWindows.set(key, arr);
      return { ok: false, retryAfter: Math.max(1, Math.ceil((60_000 - (now - (arr[0] as number))) / 1000)) };
    }
    arr.push(now);
    rateWindows.set(key, arr);
    return { ok: true, retryAfter: 0 };
  }

  function rateLimited(scope: string, retryAfter: number): Response {
    return new Response(JSON.stringify({ error: 'Rate limit exceeded', scope, retry_after: retryAfter }), {
      status: 429,
      headers: { 'content-type': 'application/json', 'retry-after': String(retryAfter) },
    });
  }

  async function serveModels(
    protocol: FormatType,
    client: ClientConfig,
    config: Config,
    forcedUpstream?: string,
  ): Promise<Response> {
    const requested = scopedUpstreamNames(client);
    if (forcedUpstream && requested.length > 0 && !requested.includes(forcedUpstream)) {
      return sendJson(403, {
        error: `Provider '${forcedUpstream}' is not allowed for this client`,
        upstream: forcedUpstream,
      });
    }
    const names = forcedUpstream ? [forcedUpstream] : requested;
    const disabled = names.filter((name) => config.upstreams[name]?.enabled === false);
    const active = names.filter((name) => config.upstreams[name] && config.upstreams[name]?.enabled !== false);
    if (names.length > 0 && active.length === 0) {
      return sendJson(403, {
        error: 'All providers for this client are disabled',
        disabled,
        hint: disabled.map((name) => `ocproxy provider enable ${name}`).join(' ; '),
      });
    }
    // id → { upstream name, provider type } — type is ignored by OpenAI clients but
    // lets a primary mesh-merge by (providerType, modelId) when probing this worker.
    const seen = new Map<string, { upstream: string; provider: string }>();
    for (const name of active) {
      const cfg = config.upstreams[name] as UpstreamConfig;
      const provider = String(cfg.type ?? 'openai-compatible');
      for (const id of await loadModelIds(name, cfg, config)) {
        const bare = policyModel(id, active, config.upstreams);
        if (!modelPermitted(client, bare)) continue;
        if (!seen.has(id)) seen.set(id, { upstream: name, provider });
      }
    }
    const entries = [...seen.entries()].map(([id, meta]) => ({ id, upstream: meta.upstream, provider: meta.provider }));
    if (protocol === 'anthropic') {
      return sendJson(200, {
        data: entries.map((entry) => ({
          type: 'model',
          id: entry.id,
          display_name: entry.id,
          provider: entry.provider,
          owned_by: entry.upstream,
        })),
        has_more: false,
        first_id: entries[0]?.id ?? null,
        last_id: entries[entries.length - 1]?.id ?? null,
      });
    }
    if (protocol === 'gemini') {
      return sendJson(200, {
        models: entries.map((entry) => ({
          name: `models/${entry.id}`,
          displayName: entry.id,
          provider: entry.provider,
          owned_by: entry.upstream,
        })),
      });
    }
    return sendJson(200, {
      object: 'list',
      data: entries.map((entry) => ({
        id: entry.id,
        object: 'model',
        owned_by: entry.upstream,
        provider: entry.provider,
      })),
      ...(disabled.length > 0 ? { disabled_upstreams: disabled } : {}),
    });
  }

  const MODEL_CACHE_VERSION = 2;
  const MODEL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

  async function loadModelIds(name: string, cfg: UpstreamConfig, config: Config): Promise<string[]> {
    const adapter = getUpstreamAdapter(cfg.type ?? 'openai-compatible');
    const adapterCtx = { cfg, config, protocol: 'openai', incomingPath: '', now: system.now() };
    const endpoint = adapter.modelsUrl(adapterCtx);
    if (!endpoint) return [];
    if (!checkUpstreamUrl(endpoint).ok) return [];
    const cacheDir = path.join(resolvePathSet(runtime).cache, 'models');
    const cacheFile = path.join(cacheDir, `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
    try {
      if (fs.statKind(cacheFile) === 'file') {
        const cached = JSON.parse(fs.readText(cacheFile)) as unknown;
        // Versioned shape is the proxy catalog cache. A legacy id array has no
        // timestamp, so it is not treated as fresh.
        if (
          cached &&
          typeof cached === 'object' &&
          !Array.isArray(cached) &&
          (cached as { v?: number }).v === MODEL_CACHE_VERSION &&
          Array.isArray((cached as { ids?: unknown }).ids) &&
          system.now() - Number((cached as { at?: number }).at ?? 0) < MODEL_CACHE_TTL_MS
        ) {
          const ids = (cached as { ids: string[] }).ids;
          return cfg.type === 'opencode-free' ? ids.filter((id) => id === 'big-pickle' || id.endsWith('-free')) : ids;
        }
      }
    } catch {
      /* no cache */
    }
    try {
      const res = await network.fetch(endpoint, {
        headers: { ...adapter.modelsHeaders(adapterCtx), ...(cfg.headers ?? {}) },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ids = idsFromCatalogPayload(await res.json(), cfg.type === 'opencode-free');
      fs.mkdirp(cacheDir);
      fs.writeText(cacheFile, JSON.stringify({ v: MODEL_CACHE_VERSION, at: system.now(), ids }));
      return ids;
    } catch {
      try {
        if (fs.statKind(cacheFile) === 'file') {
          const cached = JSON.parse(fs.readText(cacheFile)) as unknown;
          const rawIds = Array.isArray(cached)
            ? cached
            : cached &&
                typeof cached === 'object' &&
                !Array.isArray(cached) &&
                (cached as { v?: number }).v === MODEL_CACHE_VERSION &&
                Array.isArray((cached as { ids?: unknown }).ids)
              ? (cached as { ids: unknown[] }).ids
              : null;
          if (rawIds) {
            const ids = rawIds.filter((id): id is string => typeof id === 'string');
            return cfg.type === 'opencode-free' ? ids.filter((id) => id === 'big-pickle' || id.endsWith('-free')) : ids;
          }
        }
      } catch {
        /* no stale cache */
      }
      return [];
    }
  }

  async function resolveUpstream(
    client: ClientConfig,
    config: Config,
    model: string,
    forcedUpstream?: string,
  ): Promise<ResolvedUpstream | null> {
    const requested = scopedUpstreamNames(client);
    const names = forcedUpstream ? [forcedUpstream] : requested;
    if (names.length === 0) return null;
    const known: Record<string, UpstreamConfig | undefined> = {};
    for (const name of names) known[name] = config.upstreams[name];

    if (model?.includes(':')) {
      const parts = model.split(':');
      const prefix = parts[0] as string;
      const rest = parts.slice(1).join(':');
      const forcedName = known[prefix]
        ? prefix
        : names.find((name) => known[name] && providerId(name, known[name]) === prefix);
      const forced = forcedName ? known[forcedName] : undefined;
      if (forcedName && forced) {
        return {
          name: forcedName,
          cfg: forced,
          model: stripProviderPrefix(forcedName, forced, rest) ?? rest,
        };
      }
    }
    if (names.length === 1 || !model) {
      const name = names[0] as string;
      return { name, cfg: known[name] ?? null, model: stripProviderPrefix(name, known[name], model) ?? model };
    }
    if (model) {
      // Disabled upstreams are invisible to catalog matching.
      for (const name of names) {
        const cfg = known[name];
        if (!cfg || cfg.enabled === false) continue;
        const ids = await loadModelIds(name, cfg, config);
        const candidate = stripProviderPrefix(name, cfg, model);
        if (ids.includes(model)) return { name, cfg, model };
        if (candidate && candidate !== model && ids.includes(candidate)) return { name, cfg, model: candidate };
      }
    }
    return { name: null, cfg: null, model, names };
  }

  const handle = async function handle(req: Request): Promise<Response> {
    const id = nextRequestId();
    const startedAt = system.now();
    let config: Config;
    try {
      config = configLoader.load();
    } catch {
      return sendJson(500, { error: 'Invalid configuration' });
    }

    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/health') return sendJson(200, { ok: true });
    if (headersOverLimit(req)) return sendJson(431, { error: 'Request headers too large' });

    // Data-plane usage read: requires a token with the `usage` scope.
    if (url.pathname === '/v1/usage' || url.pathname === '/v1/usage/') {
      if (req.method !== 'GET') return sendJson(405, { error: 'method not allowed' });
      const presented = presentedClientToken(req, url);
      const client = presented ? findClient(config, presented, runtime) : null;
      if (!client) return sendJson(401, { error: 'Invalid or missing token' });
      if (!(client.scopes ?? []).includes('usage')) {
        return sendJson(403, { error: 'token lacks the usage scope' });
      }
      const since = url.searchParams.get('since') ?? undefined;
      const sinceMs = parseSince(since);
      const summary = readUsage(runtime, paths, sinceMs, { client: client.name });
      return sendJson(200, {
        since: since ?? '7d',
        window_ms: sinceMs,
        ...summary,
      });
    }

    const route = routeProtocol(url.pathname) ?? routeUpstreamPath(url.pathname, config);
    if (!route) {
      return sendJson(404, {
        error: 'unsupported path',
        hint: 'use /openai/v1, /anthropic/v1, /gemini/v1beta, /google/v1beta, or /<provider>/v1/*',
      });
    }
    const forcedUpstream = 'upstream' in route ? (route.upstream as string) : undefined;
    // Only chat endpoints go through translation. Everything else
    // (/v1/images/*, /v1/audio/*, /v1/videos/*, /v1/embeddings, ...) is raw
    // pass-through: same path, same bytes, auth/base-url rewritten only.
    const chatRoute = isChatEndpoint(route.rest);

    const hopIds = (req.headers.get('x-ocproxy-hop') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (hopIds.includes(instanceId)) return sendJson(508, { error: 'Loop detected' });

    const presented = presentedClientToken(req, url);
    const peer = throttleClientKey(req);
    const now = system.now();
    const failure = authFailures.get(peer);
    if (failure && now < failure.blockedUntil) {
      audit(runtime, { id, level: 'warn', event: 'auth', status: 429, detail: 'auth throttled' });
      return sendJson(429, { error: 'Too many failed attempts' });
    }
    const client = presented ? findClient(config, presented, runtime) : null;
    if (!client) {
      const next = failure && now - failure.since < 60_000 ? failure : { count: 0, since: now, blockedUntil: 0 };
      next.count += 1;
      if (next.count >= 8) {
        next.blockedUntil = now + 30_000;
        next.count = 0;
        next.since = now;
      }
      authFailures.set(peer, next);
      audit(runtime, { id, level: 'warn', event: 'auth', status: 401, detail: 'invalid or expired token' });
      return sendJson(401, { error: 'Invalid or missing token' });
    }
    authFailures.delete(peer);
    // every token tracks last-used (throttled to one write per minute each).
    touchNodeTokenSeen(runtime, client.name, now);
    // `usage` is a read scope; proxy traffic still needs `proxy`.
    if (!(client.scopes ?? []).includes('proxy')) {
      return sendJson(403, { error: 'token lacks the proxy scope' });
    }
    const scopedProviders = scopedUpstreamNames(client);
    if (forcedUpstream && scopedProviders.length > 0 && !scopedProviders.includes(forcedUpstream)) {
      return sendJson(403, {
        error: `Provider '${forcedUpstream}' is not allowed for this client`,
        upstream: forcedUpstream,
      });
    }

    const clientRate = rateAllowed(`client:${client.name}`, client.rate_limit?.requests_per_minute);
    if (!clientRate.ok) {
      audit(runtime, { id, level: 'warn', event: 'rate', status: 429, client: client.name, detail: 'client' });
      return rateLimited(`client:${client.name}`, clientRate.retryAfter);
    }

    if (req.method === 'GET' && route.rest.endsWith('/models')) {
      return serveModels(route.protocol, client, config, forcedUpstream);
    }

    const maxBody = client.max_body_bytes ?? MAX_BODY_BYTES;
    const bodyBytes = await readCappedBody(req, maxBody);
    if (bodyBytes === null) {
      audit(runtime, {
        id,
        level: 'warn',
        event: 'body',
        status: 413,
        client: client.name,
        detail: `over ${maxBody} bytes`,
      });
      return sendJson(413, { error: 'Request body too large' });
    }

    try {
      const contentType = req.headers.get('content-type') ?? '';
      let json: Record<string, unknown> | null = null;
      let requestedModel = '';
      if (bodyBytes.length > 0 && contentType.includes('json')) {
        try {
          json = JSON.parse(new TextDecoder().decode(bodyBytes)) as Record<string, unknown>;
          requestedModel = typeof json.model === 'string' ? json.model : '';
        } catch {
          /* forward as-is */
        }
      }
      // Gemini SDKs carry the model in the URL; that value is authoritative.
      if (route.protocol === 'gemini') {
        const urlModel = geminiUrlModel(url.pathname);
        if (urlModel) requestedModel = urlModel;
      }
      // Multipart / binary media routes have no JSON body to carry a model;
      // a `?model=<provider>:<model>` query keeps provider selection possible.
      if (!requestedModel && !chatRoute) {
        const qm = url.searchParams.get('model');
        if (qm) requestedModel = qm;
      }
      let body = bodyBytes;
      if (chatRoute && json) {
        const normalized = normalizeChatRequest(route.protocol, json);
        if (normalized.changes.length > 0) {
          json = normalized.body;
          body = new TextEncoder().encode(JSON.stringify(json));
        }
      }

      const scopedNames = scopedUpstreamNames(client);
      const policyNames = forcedUpstream ? [...new Set([forcedUpstream, ...scopedNames])] : scopedNames;
      const bareModel = requestedModel ? policyModel(requestedModel, policyNames, config.upstreams) : '';
      if (bareModel && !modelPermitted(client, bareModel)) {
        return sendJson(403, { error: 'Model not allowed for this client', model: bareModel });
      }

      const resolved = await resolveUpstream(client, config, requestedModel, forcedUpstream);

      // Ordered rules: first match wins. Evaluated before any provider or mesh
      // dispatch so deny/limit rules apply equally to local and node backends.
      let rulesChangedBody = false;
      for (const rule of config.rules) {
        if (rule.match.client && !globMatch(rule.match.client, client.name)) continue;
        if (rule.match.model && !globMatch(rule.match.model, bareModel)) continue;
        if (rule.action === 'deny') return sendJson(403, { error: 'Denied by rule', rule: rule.id });
        if (rule.action === 'limit') {
          if (rule.limit?.rpm) {
            const ruleRate = rateAllowed(`rule:${rule.id}`, rule.limit.rpm);
            if (!ruleRate.ok) return rateLimited(`rule:${rule.id}`, ruleRate.retryAfter);
          }
          if (json && rule.limit?.max_output_tokens) {
            const cap = rule.limit.max_output_tokens;
            if (route.protocol === 'gemini') {
              const generation =
                json.generationConfig && typeof json.generationConfig === 'object'
                  ? (json.generationConfig as Record<string, unknown>)
                  : {};
              const current = Number(generation.maxOutputTokens ?? Number.POSITIVE_INFINITY);
              json.generationConfig = { ...generation, maxOutputTokens: Math.min(current, cap) };
            } else if (route.protocol === 'anthropic') {
              const current = Number(json.max_tokens ?? Number.POSITIVE_INFINITY);
              json.max_tokens = Math.min(current, cap);
            } else {
              const current = Number(json.max_tokens ?? json.max_completion_tokens ?? Number.POSITIVE_INFINITY);
              const capped = Math.min(current, cap);
              if (json.max_tokens !== undefined) json.max_tokens = capped;
              else json.max_completion_tokens = capped;
            }
            rulesChangedBody = true;
          }
        }
        break;
      }
      if (rulesChangedBody) body = new TextEncoder().encode(JSON.stringify(json));

      // Context budgeting: trim before local or mesh dispatch. A mesh-only
      // request has no local provider window, so only an explicit max_tokens
      // budget applies.
      const contextCfg = {
        ...(config.context ?? {}),
        ...(client.context ?? {}),
      } as {
        enabled?: boolean;
        strategy?: ContextStrategy;
        max_tokens?: number;
        reserve_output?: number;
        safety_margin?: number;
        keep_turns?: number;
        keep_tail?: number;
      };
      const conversation =
        json && Array.isArray(json.messages)
          ? json.messages
          : json && Array.isArray(json.contents)
            ? json.contents
            : null;
      if (chatRoute && contextCfg.enabled !== false && json && conversation) {
        const window = resolved?.cfg?.context_window;
        const budget =
          contextCfg.max_tokens ??
          (window ? window - (contextCfg.reserve_output ?? 1024) - (contextCfg.safety_margin ?? 256) : undefined);
        if (budget && budget > 0) {
          const result = applyContext(conversation, {
            strategy: contextCfg.strategy ?? 'passthrough',
            budgetTokens: budget,
            keepTurns: contextCfg.keep_turns,
            keepTail: contextCfg.keep_tail,
          });
          if (result.trimmed > 0) {
            if (Array.isArray(json.messages)) json.messages = result.messages;
            else json.contents = result.messages;
            body = new TextEncoder().encode(JSON.stringify(json));
            audit(runtime, {
              id,
              event: 'context',
              client: client.name,
              upstream: resolved?.name ?? 'mesh',
              detail: `${result.strategy} ${result.before}->${result.after}`,
            });
          }
        }
      }

      // Provider-first mesh: if no local upstream has the model, try node backends
      // from the last probe cache before failing the request.
      const pinNode = (req.headers.get('x-ocproxy-pin-node') ?? '').trim();
      const pinLocalOnly = pinNode === 'local';
      if (!resolved?.cfg && !forcedUpstream && bareModel && !pinLocalOnly) {
        const nodeOnly = listNodeBackendsForModel(
          runtime,
          meshNodesPath,
          paths.cache,
          bareModel,
          undefined,
          system.now(),
          meshInstanceCooldown,
        ).filter((nb) => !pinNode || nb.node === pinNode);
        for (const nb of nodeOnly) {
          const target = new URL(`${url.pathname}${outboundSearch(url.search)}`, nb.url);
          const check = checkUpstreamUrl(target.href, url.origin);
          if (!check.ok) continue;
          const headers = forwardHeaders(req, route.protocol);
          headers.set('authorization', `Bearer ${nb.token}`);
          headers.set('x-ocproxy-hop', [...hopIds, instanceId].join(','));
          headers.set('x-ocproxy-peer', 'mesh');
          try {
            const hop = await network.fetch(target, {
              method: req.method,
              headers,
              body: body.length ? body : undefined,
              signal: AbortSignal.timeout(60_000),
            });
            const key = meshBackendKey('node', nb.node, nb.upstreamLabel);
            // A node's gate rejection is about this body, not the node: pass it on uncooled.
            const hopGate = hop.headers.get(REASON_HEADER) === FREE_GATE_REASON;
            if (!hopGate && (hop.status === 429 || hop.status >= 500)) {
              markMeshInstanceCooldown(meshInstanceCooldown, key, system.now());
              continue;
            }
            audit(runtime, {
              id,
              event: 'mesh',
              client: client.name,
              upstream: `node:${nb.node}`,
              model: bareModel,
              status: hop.status,
              ms: system.now() - startedAt,
              detail: hopGate ? 'free gate rejected the client tool roster' : `via ${nb.upstreamLabel}`,
            });
            recordUsage(runtime, resolvePathSet(runtime), {
              ts: system.now(),
              client: client.name,
              upstream: `node:${nb.node}`,
              model: bareModel,
              status: hop.status,
              ms: system.now() - startedAt,
              bytesIn: body.length,
              bytesOut: Number(hop.headers.get('content-length') ?? 0) || 0,
              ...(hopGate ? { reason: FREE_GATE_REASON } : {}),
            });
            const out = new Headers(hop.headers);
            out.delete('content-length');
            out.delete('content-encoding');
            return new Response(hop.body, { status: hop.status, headers: out });
          } catch {
            markMeshNodeUnreachable(runtime, meshNodesPath, nb.node, system.now());
          }
        }
      }
      if (!resolved?.cfg) {
        const disabledNames = (forcedUpstream ? [forcedUpstream] : (resolved?.names ?? [])).filter(
          (name) => config.upstreams[name]?.enabled === false,
        );
        const candidates = forcedUpstream ? [forcedUpstream] : (resolved?.names ?? []);
        if (!requestedModel && !chatRoute) {
          // Media/multipart route with no model anywhere: name the selection
          // mechanics instead of pretending a model lookup failed.
          return sendJson(400, {
            error: 'This route needs a provider selection',
            upstreams: candidates,
            ...(candidates.length === 1
              ? {}
              : { hint: 'Append ?model=<provider>:<model> to the URL, or use /<provider>/v1/... to force one' }),
          });
        }
        return sendJson(400, {
          error: 'Model not found in any configured provider',
          model: requestedModel,
          upstreams: candidates,
          ...(disabledNames.length > 0 ? { disabled_upstreams: disabledNames } : {}),
          ...(disabledNames.length > 0
            ? { hint: `Enable: ${disabledNames.map((n) => `ocproxy provider enable ${n}`).join(' ; ')}` }
            : { hint: 'Use <provider>:<model> to force a provider' }),
        });
      }
      if (resolved.cfg.enabled === false) {
        return sendJson(403, {
          error: `Provider '${resolved.name}' is disabled`,
          upstream: resolved.name,
          hint: `Enable it with: ocproxy provider enable ${resolved.name}`,
        });
      }
      if (missingRequiredSession(resolved.cfg, req, json)) {
        return sendJson(403, {
          error: `Provider '${resolved.name}' requires a session`,
          upstream: resolved.name,
          hint: `Set a session with: ocproxy provider set ${resolved.name} --session VALUE`,
        });
      }

      let upstreamName = resolved.name as string;
      let upstreamCfg = resolved.cfg as UpstreamConfig;
      const resolvedModel = resolved.model || requestedModel;
      if (json && requestedModel && requestedModel !== resolvedModel) {
        json.model = resolvedModel;
        body = new TextEncoder().encode(JSON.stringify(json));
      }

      let upstreamType = upstreamCfg.type ?? 'openai-compatible';
      const protocol = route.protocol;
      const clientRequestUrl = url.toString();
      const clientWantsStream =
        json?.stream === true || (protocol === 'gemini' && /:streamGenerateContent(?:$|\?)/.test(url.pathname));
      // Format selection is derived from the route (client format) and the
      // upstream's passed probes — never configured per client-upstream pair.
      let formatSelection: FormatSelection = chatRoute
        ? selectFormat(protocol, upstreamCfg)
        : { kind: 'native', format: protocol };
      if (chatRoute && upstreamType === 'opencode-free' && protocol !== 'openai') {
        // The free lane gate only accepts the CLI's OpenAI-shaped request.
        if (!passedFormats(upstreamCfg).includes('openai')) {
          formatSelection = { kind: 'none', reason: 'the free lane needs a passed openai probe' };
        } else {
          formatSelection = { kind: 'convert', from: protocol, to: 'openai' };
        }
      }
      if (formatSelection.kind === 'none') {
        return sendJson(400, {
          error: 'no usable provider format',
          client_format: protocol,
          upstream: upstreamName,
          formats: upstreamCfg.formats ?? [],
          hint: `Run: ocproxy provider probe ${upstreamName} --format ${protocol}`,
        });
      }
      const targetFormat: FormatType = formatSelection.kind === 'native' ? protocol : formatSelection.to;
      let translated = false;
      let inputTokens = 0;
      let usedPath: string = route.rest;
      const clientStream = clientWantsStream;
      const clientWireBody = body;
      if (formatSelection.kind === 'convert' && json && typeof json === 'object') {
        const localStream = clientStream;
        const model = json.model === undefined ? undefined : String(json.model);
        const targetModel = resolved.model || (model?.includes(':') ? model.split(':').slice(1).join(':') : model);
        const converted = encodeRequest(
          targetFormat,
          decodeRequest(protocol, json, { stream: localStream, url: clientRequestUrl, model: targetModel }),
        );
        if (
          targetFormat !== 'gemini' &&
          targetModel !== undefined &&
          converted.body &&
          typeof converted.body === 'object'
        ) {
          (converted.body as Record<string, unknown>).model = targetModel;
        } else if (converted.body && typeof converted.body === 'object') {
          Reflect.deleteProperty(converted.body as Record<string, unknown>, 'model');
        }
        translated = true;
        inputTokens = estimateRequestTokens(json, converted.dropped);
        if (converted.dropped.length > 0) {
          // Translation losses: bounded sample in the audit log so unsupported
          // fields and media parts stay diagnosable without echoing to clients.
          audit(runtime, {
            id,
            event: 'translation',
            client: client.name,
            upstream: upstreamName,
            detail:
              converted.dropped.slice(0, 16).join(', ') +
              (converted.dropped.length > 16 ? `, +${converted.dropped.length - 16} more` : ''),
          });
        }
        const rewritten = converted.body as Record<string, unknown>;
        const normalizedTarget = normalizeChatRequest(targetFormat, rewritten);
        json = normalizedTarget.changes.length > 0 ? normalizedTarget.body : rewritten;
        body = new TextEncoder().encode(JSON.stringify(json));
        // Convert routes speak the target format's path; client query strings
        // such as `?alt=sse` must not leak onto OpenAI or Anthropic.
        usedPath =
          targetFormat === 'openai'
            ? '/v1/chat/completions'
            : targetFormat === 'anthropic'
              ? '/v1/messages'
              : `/v1beta/models/${encodeURIComponent(String(targetModel ?? rewritten.model ?? ''))}:${localStream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`;
      }

      // Free lane: translate to OpenAI first, then shape the body like the
      // CLI's agent request. Non-streaming clients get the SSE aggregated
      // back into one completion, then re-encoded if the client is not OpenAI.
      let freeLaneAggregate = false;
      let freeLaneMergedTools = false;
      let freeLaneTools: { total: number; client: number } | undefined;
      if (chatRoute && upstreamCfg.type === 'opencode-free' && json && Array.isArray(json.messages)) {
        const sanitized = sanitizeMessages(json.messages);
        const { body: freeBody, merged } = buildFreeBody(
          resolvedModel,
          sanitized,
          json.tools,
          Number(json.max_completion_tokens ?? json.max_tokens) || undefined,
          client.tools_mode ?? config.tools_mode ?? 'merge',
          undefined,
          { harness: config.free_lane?.harness_prompt === true },
        );
        freeLaneTools = {
          total: freeBody.tools.length,
          client: Array.isArray(json.tools) ? json.tools.length : 0,
        };
        json = { ...json, ...freeBody } as typeof json;
        freeLaneAggregate = !clientWantsStream;
        freeLaneMergedTools = merged;
        const cachedShape = preferredShape();
        if (cachedShape && cachedShape !== 'both') {
          applyToolShape(json.messages as Record<string, unknown>[], cachedShape);
        }
        body = new TextEncoder().encode(JSON.stringify(json));
      }

      const adapter = getUpstreamAdapter(upstreamType, targetFormat, clientStream);
      if (formatSelection.kind === 'native') {
        // Native format: preserve the client's route path (only auth/URL rewrite).
        usedPath = `${route.rest}${outboundSearch(url.search)}`;
        if (protocol === 'gemini' && resolvedModel) {
          usedPath = rewriteGeminiModel(usedPath, resolvedModel);
        }
      }
      const baseUrl = upstreamCfg.base_url ?? adapter.defaultBaseUrl;
      if (!baseUrl) return sendJson(500, { error: 'Provider has no base URL' });

      const upstreamCheck = checkUpstreamUrl(baseUrl, url.origin);
      if (!upstreamCheck.ok) {
        return sendJson(upstreamCheck.kind === 'self' ? 508 : 403, { error: upstreamCheck.message });
      }

      const upstreamKey =
        upstreamCfg.api_key ?? (upstreamType === 'opencode-free' ? config.identity?.authorization : undefined);
      if (!upstreamKey && upstreamType !== 'opencode-free') return sendJson(500, { error: 'Provider has no API key' });

      const upstreamRate = rateAllowed(`upstream:${upstreamName}`, upstreamCfg.rate_limit?.requests_per_minute);
      if (!upstreamRate.ok) return rateLimited(`upstream:${upstreamName}`, upstreamRate.retryAfter);

      // One upstream attempt: its own inflight accounting, adapter URL/auth
      // and the egress walk. Failover walks same-type candidates afterwards.
      const attemptUpstream = async (
        candName: string,
        candCfg: UpstreamConfig,
        urlOverride?: URL,
        extraHeaders?: Record<string, string>,
      ): Promise<{
        res: Response | null;
        usedEgress: string;
        timedOut: boolean;
        networkError: boolean;
        gateRejected: boolean;
        limited?: boolean;
        release: () => void;
      }> => {
        const candAdapter = getUpstreamAdapter(candCfg.type ?? 'openai-compatible', targetFormat, clientStream);
        const concurrency = candCfg.concurrency;
        const inFlight = upstreamInflight.get(candName) ?? 0;
        const releaseNoop = (): void => {};
        if (concurrency && inFlight >= concurrency) {
          return {
            res: null,
            usedEgress: 'direct',
            timedOut: false,
            networkError: false,
            gateRejected: false,
            limited: true,
            release: releaseNoop,
          };
        }
        if (concurrency) upstreamInflight.set(candName, inFlight + 1);
        let released = false;
        const releaseCand = () => {
          if (released || !concurrency) return;
          released = true;
          upstreamInflight.set(candName, Math.max(0, (upstreamInflight.get(candName) ?? 1) - 1));
        };
        const candCtx = {
          cfg: candCfg,
          config,
          protocol: targetFormat,
          incomingPath: usedPath,
          now: system.now(),
        };
        let candUrl: URL;
        try {
          candUrl = urlOverride ?? candAdapter.buildUrl(candCtx);
        } catch {
          releaseCand();
          return {
            res: null,
            usedEgress: 'direct',
            timedOut: false,
            networkError: false,
            gateRejected: false,
            release: releaseCand,
          };
        }
        const candGuard = checkUpstreamUrl(candUrl.href, url.origin);
        if (!candGuard.ok) {
          releaseCand();
          return {
            res: null,
            usedEgress: 'direct',
            timedOut: false,
            networkError: false,
            gateRejected: false,
            release: releaseCand,
          };
        }
        const candHeaders = forwardHeaders(req, targetFormat);
        candAdapter.applyAuth(candCtx, candHeaders);
        for (const [key, value] of Object.entries(candCfg.headers ?? {})) candHeaders.set(key, value);
        for (const [key, value] of Object.entries(extraHeaders ?? {})) candHeaders.set(key, value);
        if (!candHeaders.has('user-agent')) candHeaders.set('user-agent', 'ocproxy/1.0');
        candHeaders.set('x-ocproxy-hop', [...hopIds, instanceId].join(','));
        // The free lane is gated on looking like the official CLI: never leak
        // proxy markers upstream.
        if ((candCfg.type ?? 'openai-compatible') === 'opencode-free') {
          candHeaders.delete('x-ocproxy-hop');
          candHeaders.delete('x-ocproxy-peer');
        }
        // Session affinity: derive a stable x-opencode-session for Go/Console
        // clients that cannot send headers (per-conversation cache affinity).
        if (candCfg.type === 'opencode-go' || candCfg.type === 'opencode-console') {
          const { systemPrompt, firstUserMsg } = extractConversationHints(json);
          const session = resolveSession(candCfg, req, systemPrompt, firstUserMsg);
          if (session && !candHeaders.has('x-opencode-session')) {
            candHeaders.set('x-opencode-session', session);
          }
        }
        const candInit = {
          method: req.method,
          headers: candHeaders,
          body: body.length > 0 ? body : undefined,
          signal: upstreamSignal(req),
        };
        const egressAttempts = orderEgress(config);
        const egressSeq = egressAttempts.length > 0 ? egressAttempts : egressList(config);
        let res: Response | null = null;
        let usedEgress = 'direct';
        let timedOut = false;
        let networkError = false;
        let gateRejected = false;
        const candIsFree = (candCfg.type ?? 'openai-compatible') === 'opencode-free';
        for (const egress of egressSeq) {
          const state = eg(egress);
          networkError = false;
          timedOut = false;
          try {
            res =
              egress !== 'direct' && network.fetchViaProxy
                ? await network.fetchViaProxy(candUrl, candInit, egress)
                : await network.fetch(candUrl, candInit);
            usedEgress = egress;
            state.lastUsed = system.now();
            // The body decided this one: no cooldown, and another exit would get the same verdict.
            if (candIsFree && (await isFreeGateRejection(res, freeLaneMergedTools))) {
              gateRejected = true;
              state.lastErr = FREE_GATE_REASON;
              break;
            }
            if (res.status === 429) {
              state.coolingUntil = system.now() + egressCooldownMs;
              state.n429++;
              state.lastErr = '429';
              continue;
            }
            state.ok++;
            break;
          } catch (e) {
            if ((e as Error).name === 'TimeoutError') timedOut = true;
            networkError = true;
            state.coolingUntil = system.now() + egressCooldownMs;
            state.lastErr = String((e as Error).message);
          }
        }
        if (res?.ok && clientStream && (res.headers.get('content-type') ?? '').includes('text/event-stream')) {
          try {
            const peeked = await peekFirstSseChunk(res, Number(system.env('STREAM_FIRST_BYTE_TIMEOUT_MS') ?? 5000));
            if (!peeked) {
              networkError = true;
              res = null;
            } else {
              res = peeked;
            }
          } catch {
            networkError = true;
            res = null;
          }
        }
        return { res, usedEgress, timedOut, networkError, gateRejected, release: releaseCand };
      };

      // Failover: walk the client's remaining same-type upstreams when the
      // primary answers 429/5xx or the network fails. Settings come from the
      // already-loaded config.json.
      const failoverCfg = {
        enabled: config.failover?.enabled !== false,
        max_retries: config.failover?.max_retries ?? 3,
      };
      const clientUpstreamNames = (
        client.upstreams
          ? Array.isArray(client.upstreams)
            ? client.upstreams
            : [client.upstreams]
          : client.upstream
            ? [client.upstream]
            : []
      ) as string[];
      const candidates = [upstreamName, ...clientUpstreamNames.filter((n) => n && n !== upstreamName)].filter(
        (name) => {
          const cfg = config.upstreams[name];
          if (!cfg || (cfg.type ?? 'openai-compatible') !== upstreamType) return false;
          // The primary already passed format selection. A later hop reuses
          // that target format and body, so the candidate has to speak it.
          return name === upstreamName || passedFormats(cfg).includes(targetFormat);
        },
      );
      const usableCandidates = candidates.filter((name) => {
        const cfg = config.upstreams[name];
        if (!cfg || cfg.enabled === false) return false;
        if (missingRequiredSession(cfg, req, json)) return false;
        const key = cfg.api_key ?? (upstreamType === 'opencode-free' ? config.identity?.authorization : undefined);
        return Boolean(key) || upstreamType === 'opencode-free';
      });
      const maxAttempts = Math.max(
        1,
        Math.min(usableCandidates.length || 1, failoverCfg.enabled ? Math.max(failoverCfg.max_retries, 1) : 1),
      );

      let upstreamRes: Response | null = null;
      const streamTruncated = { truncated: false };
      let usedEgress = 'direct';
      let timedOut = false;
      let failoverFrom: string | undefined;
      let gateRejected = false;
      let limited = false;
      let release: () => void = (): void => {};
      // The last real upstream response is kept even when every candidate
      // fails: the client should see the gate's own 429/5xx, not a generic
      // 502 from us.
      let lastFailed: { res: Response; usedEgress: string } | null = null;
      for (const candName of usableCandidates.slice(0, maxAttempts)) {
        const candCfg = config.upstreams[candName];
        if (!candCfg) continue;
        const attempt = await attemptUpstream(candName, candCfg as UpstreamConfig);
        upstreamRes = attempt.res;
        usedEgress = attempt.usedEgress;
        timedOut = attempt.timedOut;
        release = attempt.release;
        if (upstreamName !== candName && upstreamRes) failoverFrom = failoverFrom ?? upstreamName;
        upstreamName = candName;
        upstreamCfg = candCfg as UpstreamConfig;
        // Same-type candidates would rebuild the same roster and get the same verdict.
        if (attempt.gateRejected) {
          gateRejected = true;
          break;
        }
        if (!upstreamRes) {
          if (attempt.limited) limited = true;
          release();
          continue;
        }
        if (!shouldFailOver(upstreamRes.status, attempt.networkError, failoverCfg)) break;
        audit(runtime, {
          id,
          level: 'warn',
          event: 'failover',
          status: upstreamRes.status,
          client: client.name,
          upstream: candName,
          detail: `failed over after ${upstreamRes.status}`,
        });
        lastFailed = { res: upstreamRes, usedEgress };
        release();
        upstreamRes = null;
      }
      if (!upstreamRes && lastFailed) {
        upstreamRes = lastFailed.res;
        usedEgress = lastFailed.usedEgress;
      }
      upstreamType = upstreamCfg.type ?? 'openai-compatible';

      // After local upstreams are exhausted, try node backends that still
      // advertise this model under the same provider type.
      // Optional debug pin: `x-ocproxy-pin-node: local` skips nodes; otherwise
      // a node name restricts hops to that worker.
      if (!upstreamRes && !forcedUpstream && !pinLocalOnly) {
        const nodeBackends = listNodeBackendsForModel(
          runtime,
          meshNodesPath,
          paths.cache,
          resolvedModel || bareModel,
          upstreamType,
          system.now(),
          meshInstanceCooldown,
        ).filter((nb) => !pinNode || nb.node === pinNode);
        for (const nb of nodeBackends) {
          const target = new URL(`${url.pathname}${outboundSearch(url.search)}`, nb.url);
          const check = checkUpstreamUrl(target.href, url.origin);
          if (!check.ok) continue;
          const headers = forwardHeaders(req, route.protocol);
          headers.set('authorization', `Bearer ${nb.token}`);
          headers.set('x-ocproxy-hop', [...hopIds, instanceId].join(','));
          headers.set('x-ocproxy-peer', 'mesh');
          try {
            const hop = await network.fetch(target, {
              method: req.method,
              headers,
              body: clientWireBody.length ? clientWireBody : undefined,
              signal: AbortSignal.timeout(60_000),
            });
            const key = meshBackendKey('node', nb.node, nb.upstreamLabel);
            const hopGate = hop.headers.get(REASON_HEADER) === FREE_GATE_REASON;
            if (!hopGate && (hop.status === 429 || hop.status >= 500)) {
              markMeshInstanceCooldown(meshInstanceCooldown, key, system.now());
              audit(runtime, {
                id,
                level: 'warn',
                event: 'mesh',
                status: hop.status,
                client: client.name,
                upstream: `node:${nb.node}`,
                model: resolvedModel,
                detail: `cooldown after ${hop.status}`,
              });
              continue;
            }
            if (lastFailed) release();
            audit(runtime, {
              id,
              event: 'mesh',
              client: client.name,
              upstream: `node:${nb.node}`,
              model: resolvedModel,
              status: hop.status,
              ms: system.now() - startedAt,
              detail: hopGate ? 'free gate rejected the client tool roster' : `failover via ${nb.upstreamLabel}`,
            });
            const out = new Headers(hop.headers);
            out.delete('content-length');
            out.delete('content-encoding');
            return new Response(hop.body, { status: hop.status, headers: out });
          } catch {
            markMeshNodeUnreachable(runtime, meshNodesPath, nb.node, system.now());
          }
        }
      }

      if (!upstreamRes) {
        if (limited) {
          audit(runtime, {
            id,
            level: 'warn',
            event: 'rate',
            status: 429,
            client: client.name,
            upstream: upstreamName,
            detail: 'provider concurrency limit',
          });
          return rateLimited(`concurrency:${upstreamName}`, 1);
        }
        audit(runtime, {
          id,
          level: 'error',
          event: 'upstream',
          status: timedOut ? 504 : 502,
          client: client.name,
          upstream: upstreamName,
          model: resolvedModel,
          ms: system.now() - startedAt,
          ...(failoverFrom ? { detail: `failover from ${failoverFrom} exhausted` } : {}),
        });
        return timedOut ? sendJson(504, { error: 'Provider timeout' }) : sendJson(502, { error: 'Provider error' });
      }

      // Free lane fallback: if the gate rejects the merged tool roster, retry
      // once with the exact CLI template (legacy behaviour). Reuse the normal
      // attempt path so URL guards, egress, concurrency, and stream peeking
      // still apply.
      if (
        upstreamType === 'opencode-free' &&
        json &&
        freeLaneMergedTools &&
        (upstreamRes.status === 400 || upstreamRes.status === 403)
      ) {
        json.tools = FREE_TEMPLATE.tools;
        body = new TextEncoder().encode(JSON.stringify(json ?? {}));
        const originalResponse = upstreamRes;
        const originalRelease = release;
        originalRelease();
        const attempt = await attemptUpstream(upstreamName, upstreamCfg as UpstreamConfig, undefined, {
          'x-opencode-retry': '1',
        });
        if (attempt.res) {
          void originalResponse.body?.cancel().catch(() => {});
          upstreamRes = attempt.res;
          release = attempt.release;
          usedEgress = attempt.usedEgress;
          timedOut = attempt.timedOut;
        } else {
          upstreamRes = originalResponse;
          release = originalRelease;
        }
      }

      // Tool-result shape probing: when the gate answers validation_error
      // about `output`, walk the known tool-result shapes until one passes
      // and remember the winner (schema is global, not per session).
      if (
        upstreamType === 'opencode-free' &&
        upstreamRes.status === 400 &&
        json &&
        Array.isArray(json.messages) &&
        json.messages.some((m: Record<string, unknown>) => m.role === 'tool')
      ) {
        const contentType = upstreamRes.headers.get('content-type') ?? '';
        if (contentType.includes('json') || contentType.includes('text')) {
          const originalRelease = release;
          const errText = await upstreamRes.text();
          originalRelease();
          if (/validation_error/i.test(errText) && /\boutput\b/i.test(errText)) {
            const cached = preferredShape();
            const shapes: ToolShape[] = [
              ...TOOL_SHAPES.filter((shape) => shape !== cached),
              ...(cached ? [cached] : []),
            ];
            let lastErrText = errText;
            for (const shape of shapes) {
              applyToolShape(json.messages as Record<string, unknown>[], shape);
              body = new TextEncoder().encode(JSON.stringify(json ?? {}));
              const attempt = await attemptUpstream(upstreamName, upstreamCfg as UpstreamConfig);
              if (!attempt.res) {
                attempt.release();
                release = attempt.release;
                continue;
              }
              if (attempt.res.status !== 400) {
                rememberToolShape(shape);
                release = attempt.release;
                upstreamRes = attempt.res;
                audit(runtime, {
                  id,
                  event: 'tool-shape',
                  client: client.name,
                  upstream: upstreamName,
                  detail: `accepted shape: ${shape}`,
                });
                break;
              }
              const retryCt = attempt.res.headers.get('content-type') ?? '';
              if (retryCt.includes('json') || retryCt.includes('text')) {
                const retryText = await attempt.res.text();
                attempt.release();
                if (!/validation_error/i.test(retryText) || !/\boutput\b/i.test(retryText)) {
                  rememberToolShape(shape);
                  upstreamRes = new Response(retryText, {
                    status: attempt.res.status,
                    statusText: attempt.res.statusText,
                    headers: attempt.res.headers,
                  });
                  audit(runtime, {
                    id,
                    event: 'tool-shape',
                    client: client.name,
                    upstream: upstreamName,
                    detail: `accepted shape: ${shape}`,
                  });
                  break;
                }
                lastErrText = retryText;
              } else {
                attempt.release();
                upstreamRes = attempt.res;
                break;
              }
            }
            if (!upstreamRes.ok && upstreamRes.status === 400) {
              release = originalRelease;
              upstreamRes = new Response(lastErrText, {
                status: 400,
                statusText: upstreamRes.statusText,
                headers: new Headers(upstreamRes.headers),
              });
            }
          } else {
            // Body consumed for inspection only; hand the same error back.
            upstreamRes = new Response(errText, {
              status: upstreamRes.status,
              statusText: upstreamRes.statusText,
              headers: new Headers(upstreamRes.headers),
            });
          }
        }
      }

      const outHeaders = new Headers(upstreamRes.headers);
      for (const key of ['content-encoding', 'content-length', 'transfer-encoding', 'connection']) {
        outHeaders.delete(key);
      }
      const reason = gateRejected ? FREE_GATE_REASON : undefined;
      if (reason) outHeaders.set(REASON_HEADER, reason);
      audit(runtime, {
        id,
        ...(reason ? { level: 'warn' as const } : {}),
        event: 'request',
        status: upstreamRes.status,
        ms: system.now() - startedAt,
        client: client.name,
        upstream: upstreamName,
        model: resolvedModel,
        bytes: body.length,
        egress: usedEgress,
        ...(reason
          ? {
              detail: `free gate rejected the tool roster (${freeLaneTools?.client ?? 0} client tools merged into ${freeLaneTools?.total ?? 0}); try tools_mode template for this client`,
            }
          : {}),
      });
      recordUsage(runtime, resolvePathSet(runtime), {
        ts: system.now(),
        client: client.name,
        upstream: upstreamName,
        model: resolvedModel,
        status: upstreamRes.status,
        ms: system.now() - startedAt,
        bytesIn: body.length,
        bytesOut: Number(upstreamRes.headers.get('content-length') ?? 0) || 0,
        ...(reason ? { reason } : {}),
      });
      const ttfbMs = system.now() - startedAt;
      const inspect = config.storage?.inspector?.enabled === true;
      const remember = (record: TraceRecord): void => {
        if (inspect) recordTrace(runtime, record);
      };
      const baseTrace: BaseTrace = {
        id,
        startedAt,
        timestamp: new Date(system.now()).toISOString(),
        client: client.name,
        model: resolvedModel,
        upstream: upstreamName,
        method: req.method,
        path: url.pathname,
        egress: usedEgress,
        bytes: body.length,
        request_headers: sanitizeHeaders(req.headers),
        request_body: replayRequestBody(bodyBytes, contentType),
        prompt: lastUserPrompt(json),
        streaming: clientWantsStream,
        protocol: route.protocol,
        media: inspect ? captureRequestMedia(runtime, id, json) : [],
        reason,
        tools: freeLaneTools,
        truncated: streamTruncated.truncated,
      };

      if (upstreamType === 'opencode-free' && freeLaneAggregate && upstreamRes.ok && upstreamRes.body) {
        // The upstream is always streamed (gate fingerprint); clients that
        // asked for stream:false get one aggregated completion back.
        const full = await upstreamRes.text();
        release();
        const aggregated = aggregateStream(full, resolvedModel);
        const payload =
          protocol === 'openai'
            ? aggregated
            : (JSON.parse(
                translateResponse('openai', protocol, JSON.stringify(aggregated), 'application/json', {
                  stream: false,
                  inputTokens,
                  includeUsage: true,
                }).body,
              ) as Record<string, unknown>);
        remember({
          ...baseTrace,
          status: upstreamRes.status,
          status_text: upstreamRes.statusText || undefined,
          response_headers: sanitizeHeaders(upstreamRes.headers),
          response_content_type: 'application/json',
          response_body: JSON.stringify(payload).slice(0, TEXT_PREVIEW_LIMIT),
          latency_ms: system.now() - startedAt,
          ttfb_ms: ttfbMs,
        });
        return sendJson(200, payload);
      }

      if (translated && upstreamRes.body) {
        if (!upstreamRes.ok) {
          const errBody = await upstreamRes.text();
          release();
          const message = errorTextOf(errBody);
          const translatedError = translateError(protocol, upstreamRes.status, message) as Record<string, unknown>;
          remember({
            ...baseTrace,
            status: upstreamRes.status,
            status_text: upstreamRes.statusText || undefined,
            response_headers: sanitizeHeaders(upstreamRes.headers),
            response_content_type: 'application/json',
            response_body: JSON.stringify(translatedError).slice(0, TEXT_PREVIEW_LIMIT),
            latency_ms: system.now() - startedAt,
            ttfb_ms: ttfbMs,
          });
          return sendJson(upstreamRes.status, translatedError);
        }
        const upstreamTypeHeader = upstreamRes.headers.get('content-type') ?? '';
        if (clientWantsStream && upstreamRes.body && upstreamTypeHeader.includes('text/event-stream')) {
          const converted = translateSseStream(targetFormat, protocol, upstreamRes.body, {
            inputTokens,
            onTruncated: () => {
              streamTruncated.truncated = true;
              audit(runtime, {
                id,
                level: 'warn',
                event: 'stream',
                status: upstreamRes.status,
                client: client.name,
                upstream: upstreamName,
                model: resolvedModel,
                detail: 'upstream stream ended before a terminal event',
              });
            },
          });
          if (!inspect) {
            return new Response(withRelease(converted, release), {
              status: upstreamRes.status,
              headers: { 'content-type': 'text/event-stream' },
            });
          }
          const capture = captureUpstreamResponse(
            runtime,
            baseTrace,
            new Response(converted, { status: upstreamRes.status, headers: { 'content-type': 'text/event-stream' } }),
            upstreamRes.status,
            ttfbMs,
            system.now() - startedAt,
            () => streamTruncated.truncated,
          );
          void capture.done
            .then((record) => {
              record.truncated = streamTruncated.truncated || record.truncated;
              remember(record);
            })
            .catch(() => {});
          const stream = withRelease(capture.body, release);
          return new Response(stream, {
            status: upstreamRes.status,
            headers: { 'content-type': 'text/event-stream' },
          });
        }
        const raw = await upstreamRes.text();
        release();
        const converted = translateResponse(targetFormat, protocol, raw, upstreamTypeHeader, {
          stream: clientWantsStream,
          inputTokens,
          includeUsage: true,
        });
        remember({
          ...baseTrace,
          status: upstreamRes.status,
          status_text: upstreamRes.statusText || undefined,
          response_headers: sanitizeHeaders(upstreamRes.headers),
          response_content_type: converted.contentType,
          response_body: converted.body.slice(0, TEXT_PREVIEW_LIMIT),
          latency_ms: system.now() - startedAt,
          ttfb_ms: ttfbMs,
        });
        return new Response(converted.body, {
          status: upstreamRes.status,
          headers: { 'content-type': converted.contentType },
        });
      }

      const upstreamContentType = upstreamRes.headers.get('content-type') ?? '';
      let bodyToForward = upstreamRes.body;
      const isSse = upstreamContentType.includes('text/event-stream');
      if (upstreamRes.ok && isSse && bodyToForward) {
        bodyToForward = wrapTruncatedSse(protocol, bodyToForward, streamTruncated, () => {
          streamTruncated.truncated = true;
          audit(runtime, {
            id,
            level: 'warn',
            event: 'stream',
            status: upstreamRes.status,
            client: client.name,
            upstream: upstreamName,
            model: resolvedModel,
            detail: 'upstream stream ended before a terminal event',
          });
        });
      }
      if (!inspect) {
        return new Response(withRelease(bodyToForward, release), {
          status: upstreamRes.status,
          statusText: upstreamRes.statusText,
          headers: outHeaders,
        });
      }
      const capture = captureUpstreamResponse(
        runtime,
        baseTrace,
        new Response(bodyToForward, {
          status: upstreamRes.status,
          statusText: upstreamRes.statusText,
          headers: upstreamRes.headers,
        }),
        upstreamRes.status,
        ttfbMs,
        system.now() - startedAt,
        () => streamTruncated.truncated,
      );
      void capture.done
        .then((record) => {
          record.truncated = streamTruncated.truncated || record.truncated;
          remember(record);
        })
        .catch(() => {});
      const stream = withRelease(capture.body, release);
      return new Response(stream, {
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        headers: outHeaders,
      });
    } catch (e) {
      audit(runtime, {
        id,
        level: 'error',
        event: 'request',
        status: 500,
        client: client.name,
        detail: String((e as Error).message).slice(0, 200),
      });
      return sendJson(500, { error: 'Internal proxy error' });
    }
  };

  // Flexible CORS for browser callers (e.g. the ARTEX web UI). Preflight is
  // answered without authentication; every other response carries the CORS
  // headers so browsers can read the result. An empty allow-list (default)
  // reflects the request origin, i.e. "accept any origin".
  function corsHeaders(req: Request): Record<string, string> {
    let cfg: Config | null = null;
    try {
      cfg = configLoader.load();
    } catch {
      /* fall through to env/default */
    }
    return dataPlaneCorsHeaders(req, collectCorsOrigins(cfg, runtime.system.env('OC_PROXY_CORS_ORIGINS')));
  }

  return async function wrapped(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(req) });
    }
    let res: Response;
    try {
      res = await handle(req);
    } catch (e) {
      res = sendJson(500, { error: 'Internal proxy error' });
    }
    const headers = new Headers(res.headers);
    headers.delete('set-cookie');
    headers.set('content-security-policy', "sandbox; default-src 'none'");
    headers.set('x-content-type-options', 'nosniff');
    for (const [key, value] of Object.entries(corsHeaders(req))) {
      headers.set(key, value);
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };
}
