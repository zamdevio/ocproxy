import {
  type AuditEntry,
  type ClientConfig,
  type Config,
  appendAudit,
  createConfigStore,
  isExpired,
  mintToken,
  parseExpiry,
  readAuditEntries,
  readNodeTokenSeen,
  rotateToken,
} from '@ocproxy/core';
import { ControlError } from '.';
import type { CliContext } from '../types';
import { unknownUpstreamError } from '../upstream/names';
import { clientFormats } from './translation';

/**
 * API-token operations shared by `ocproxy token` / `policy token` and the
 * dashboard API. Nothing here prints or exits.
 */

export const DEFAULT_GRACE_HOURS = 24;
export const PLAYGROUND_TOKEN_NAME = 'playground';
const PLAYGROUND_ROTATE_MS = 7 * 24 * 3_600_000;
const playgroundIssued = new Map<string, { token: string; prefix: string; at: number }>();
export const TOKEN_PROTOCOLS = ['openai', 'anthropic', 'google'] as const;
export const TOOLS_MODES = ['merge', 'template', 'client'] as const;

type Actor = 'cli' | 'dashboard';
type Protocol = (typeof TOKEN_PROTOCOLS)[number];
type ToolsMode = (typeof TOOLS_MODES)[number];

export interface TokenView {
  name: string;
  prefix: string | null;
  /** Epoch ms of the last proxied request with this token; null = never used. */
  last_used: number | null;
  scopes: string[];
  protocol: Protocol;
  /** Formats inherited from the token's scoped upstreams' passed probes. */
  formats: string[];
  upstreams: string[];
  expires_at: string;
  grace_expires_at: string | null;
  issued_at: string | null;
  rpm: number | null;
  allowed_models: string[];
  denied_models: string[];
  max_body_bytes: number | null;
  tools_mode: ToolsMode | null;
  node_link: boolean;
}

/** Fields a caller may change. `null` clears a limit or override; `undefined` leaves it alone. */
export interface TokenPatch {
  upstreams?: string[];
  expires?: string;
  scopes?: string[];
  protocol?: string;
  rpm?: number | null;
  allowed_models?: string[];
  denied_models?: string[];
  max_body_bytes?: number | null;
  tools_mode?: string | null;
}

export interface AddedToken {
  view: TokenView;
  /** The plaintext, only when ocproxy minted it (shown once). */
  token: string | null;
  /** True when no upstreams were given and the default rule picked them. */
  upstreams_defaulted: boolean;
}

export interface AuditRow {
  time: string;
  action: string;
  subject: string;
  actor: string;
  detail: string;
}

function upstreamsOf(client: ClientConfig): string[] {
  return client.upstreams ?? (client.upstream ? [client.upstream] : []);
}

export function tokenView(
  name: string,
  client: ClientConfig,
  nowMs: number,
  cfg: Config,
  lastUsed: number | null = null,
): TokenView {
  const expired = isExpired(nowMs, client.expires_at);
  const graceLive =
    !expired &&
    Boolean(client.previous_token_hash) &&
    (client.grace_expires_at === 'never' || !isExpired(nowMs, client.grace_expires_at));
  return {
    name,
    prefix: client.token_prefix ?? (client.token ? 'legacy' : null),
    last_used: lastUsed,
    scopes: client.scopes ?? ['proxy'],
    protocol: client.protocol ?? 'openai',
    formats: clientFormats(cfg, name),
    upstreams: upstreamsOf(client),
    expires_at: client.expires_at ?? 'never',
    grace_expires_at: graceLive ? (client.grace_expires_at ?? null) : null,
    issued_at: client.issued_at ?? null,
    rpm: client.rate_limit?.requests_per_minute ?? null,
    allowed_models: client.allowed_models ?? [],
    denied_models: client.denied_models ?? [],
    max_body_bytes: client.max_body_bytes ?? null,
    tools_mode: client.tools_mode ?? null,
    node_link: client.node_link === true,
  };
}

/** `never`, an ISO date, or a span like `30d` / `12h` / `30m`, as a stored `expires_at`. */
export function expiryOrThrow(nowMs: number, raw: string): string {
  const value = raw.trim() || 'never';
  const parsed = parseExpiry(nowMs, value);
  if (!parsed) throw new ControlError(`invalid expiry '${raw}' (use never, an ISO date, or 30d/12h/30m)`);
  return parsed;
}

/**
 * Upstreams for a token created without a list: the configured default, else
 * every enabled upstream (leaving out the free lane when there is a choice).
 * A token with no upstreams fails every request, so this never returns [] when
 * any upstream is enabled.
 */
export function defaultTokenUpstreams(cfg: Config): string[] | undefined {
  const configDefault = cfg.defaults?.upstream;
  if (configDefault !== undefined) return [configDefault];
  const enabled = Object.entries(cfg.upstreams)
    .filter(([, upstream]) => upstream?.enabled !== false)
    .map(([name]) => name);
  const picked = enabled.length > 1 ? enabled.filter((name) => name !== 'opencode-free') : enabled;
  return picked.length ? picked : undefined;
}

function checkName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new ControlError('token name is required');
  if (/[\s/]/.test(trimmed)) throw new ControlError(`token name '${trimmed}' cannot contain spaces or '/'`);
  return trimmed;
}

function limit(label: string, value: number | null): number | undefined {
  if (value === null) return undefined;
  if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(value)) {
    throw new ControlError(`${label} must be a whole number above 0`);
  }
  return value;
}

function models(list: string[]): string[] {
  return list.map((item) => item.trim()).filter(Boolean);
}

/** Validate a patch against the current config and turn it into stored fields. */
function applyPatch(cfg: Config, client: ClientConfig, patch: TokenPatch, nowMs: number): string[] {
  const changed: string[] = [];
  if (patch.upstreams !== undefined) {
    const names = models(patch.upstreams);
    if (!names.length) throw new ControlError('pick at least one provider');
    const problem = unknownUpstreamError(names, cfg.upstreams);
    if (problem) throw new ControlError(problem);
    client.upstreams = names;
    client.upstream = names[0];
    changed.push(`upstreams=${names.join(',')}`);
  }
  if (patch.expires !== undefined) {
    client.expires_at = expiryOrThrow(nowMs, patch.expires);
    changed.push(`expires=${client.expires_at}`);
  }
  if (patch.scopes !== undefined) {
    const scopes = models(patch.scopes);
    if (!scopes.length || scopes.some((scope) => scope !== 'proxy' && scope !== 'usage')) {
      throw new ControlError('scopes must be a subset of: proxy, usage');
    }
    client.scopes = [...new Set(scopes)] as Array<'proxy' | 'usage'>;
  }
  if (patch.protocol !== undefined) {
    if (!(TOKEN_PROTOCOLS as readonly string[]).includes(patch.protocol)) {
      throw new ControlError(`protocol must be one of: ${TOKEN_PROTOCOLS.join(', ')}`);
    }
    client.protocol = patch.protocol as Protocol;
    changed.push(`protocol=${patch.protocol}`);
  }
  if (patch.rpm !== undefined) {
    const rpm = limit('rpm', patch.rpm);
    client.rate_limit = rpm === undefined ? undefined : { ...client.rate_limit, requests_per_minute: rpm };
    changed.push(`rpm=${rpm ?? 'none'}`);
  }
  if (patch.allowed_models !== undefined) {
    client.allowed_models = models(patch.allowed_models);
    changed.push(`allow=${client.allowed_models.length}`);
  }
  if (patch.denied_models !== undefined) {
    client.denied_models = models(patch.denied_models);
    changed.push(`deny=${client.denied_models.length}`);
  }
  if (patch.max_body_bytes !== undefined) {
    client.max_body_bytes = limit('max body bytes', patch.max_body_bytes);
    changed.push(`max_body=${client.max_body_bytes ?? 'none'}`);
  }
  if (patch.tools_mode !== undefined) {
    if (patch.tools_mode !== null && !(TOOLS_MODES as readonly string[]).includes(patch.tools_mode)) {
      throw new ControlError(`tools mode must be one of: ${TOOLS_MODES.join(', ')}, default`);
    }
    client.tools_mode = (patch.tools_mode ?? undefined) as ToolsMode | undefined;
    changed.push(`tools_mode=${patch.tools_mode ?? 'default'}`);
  }
  return changed;
}

function store(ctx: CliContext) {
  return createConfigStore(ctx.configFile, ctx.runtime);
}

function audit(ctx: CliContext, entry: AuditEntry): void {
  appendAudit(ctx.runtime, entry);
}

export function listTokens(ctx: CliContext): TokenView[] {
  const now = ctx.runtime.system.now();
  const cfg = store(ctx).read();
  const seen = readNodeTokenSeen(ctx.runtime);
  return Object.entries(cfg.clients)
    .filter(([name]) => name !== PLAYGROUND_TOKEN_NAME)
    .map(([name, client]) => tokenView(name, client, now, cfg, seen[name] ?? null));
}

export function getToken(ctx: CliContext, name: string): TokenView {
  const cfg = store(ctx).read();
  const client = cfg.clients[name];
  if (!client) throw new ControlError(`token '${name}' not found`);
  const seen = readNodeTokenSeen(ctx.runtime);
  return tokenView(name, client, ctx.runtime.system.now(), cfg, seen[name] ?? null);
}

/** Create a token. `value` stores a caller-chosen secret (hash only) instead of minting one. */
export function addToken(
  ctx: CliContext,
  rawName: string,
  patch: TokenPatch & { value?: string },
  actor: Actor,
  opts: { reserved?: boolean } = {},
): AddedToken {
  const name = checkName(rawName);
  if (name === PLAYGROUND_TOKEN_NAME && !opts.reserved) {
    throw new ControlError(`token name '${PLAYGROUND_TOKEN_NAME}' is reserved for the dashboard playground`);
  }
  const now = ctx.runtime.system.now();
  const minted = mintToken(ctx.runtime.crypto);
  const secret = patch.value ?? minted.token;
  let defaulted = false;
  let created: ClientConfig | undefined;
  store(ctx).update((draft) => {
    if (draft.clients[name]) throw new ControlError(`token '${name}' already exists`);
    const client: ClientConfig = {
      token_hash: ctx.runtime.crypto.sha256(secret),
      token_prefix: secret.slice(0, 12),
      scopes: ['proxy'],
      protocol: 'openai',
      expires_at: 'never',
      issued_at: new Date(now).toISOString(),
    };
    const given = patch.upstreams !== undefined && models(patch.upstreams).length > 0;
    applyPatch(draft, client, given ? patch : { ...patch, upstreams: undefined }, now);
    if (!given) {
      defaulted = true;
      const picked = defaultTokenUpstreams(draft);
      client.upstreams = picked;
      client.upstream = picked?.[0];
    }
    draft.clients[name] = client;
    created = client;
  });
  const seen = readNodeTokenSeen(ctx.runtime);
  const view = tokenView(name, created as ClientConfig, now, store(ctx).read(), seen[name] ?? null);
  audit(ctx, {
    actor,
    event: 'token.created',
    name,
    prefix: view.prefix ?? undefined,
    detail: `upstreams=${view.upstreams.join(',') || '-'} expires=${view.expires_at}`,
  });
  return { view, token: patch.value === undefined ? secret : null, upstreams_defaulted: defaulted };
}

export function updateToken(
  ctx: CliContext,
  name: string,
  patch: TokenPatch,
  actor: Actor,
): { before: TokenView; after: TokenView } {
  const now = ctx.runtime.system.now();
  let before: TokenView | undefined;
  let after: TokenView | undefined;
  let changed: string[] = [];
  store(ctx).update((draft) => {
    const client = draft.clients[name];
    if (!client) throw new ControlError(`token '${name}' not found`);
    before = tokenView(name, structuredClone(client), now, draft);
    changed = applyPatch(draft, client, patch, now);
    after = tokenView(name, client, now, draft);
  });
  if (changed.length) audit(ctx, { actor, event: 'token.updated', name, detail: changed.join(' ') });
  return { before: before as TokenView, after: after as TokenView };
}

export function renameToken(ctx: CliContext, from: string, rawTo: string, actor: Actor): TokenView {
  const to = checkName(rawTo);
  if (from === PLAYGROUND_TOKEN_NAME || to === PLAYGROUND_TOKEN_NAME) {
    throw new ControlError(`token name '${PLAYGROUND_TOKEN_NAME}' is reserved for the dashboard playground`);
  }
  let renamed: ClientConfig | undefined;
  store(ctx).update((draft) => {
    const client = draft.clients[from];
    if (!client) throw new ControlError(`token '${from}' not found`);
    if (to === from) {
      renamed = client;
      return;
    }
    if (draft.clients[to]) throw new ControlError(`token '${to}' already exists`);
    draft.clients[to] = client;
    delete draft.clients[from];
    renamed = client;
  });
  if (to !== from) audit(ctx, { actor, event: 'token.renamed', name: to, detail: `from=${from}` });
  return tokenView(to, renamed as ClientConfig, ctx.runtime.system.now(), store(ctx).read());
}

export function removeToken(ctx: CliContext, name: string, actor: Actor): { remaining: number } {
  if (name === PLAYGROUND_TOKEN_NAME) {
    throw new ControlError(`token name '${PLAYGROUND_TOKEN_NAME}' is reserved for the dashboard playground`);
  }
  let remaining = 0;
  store(ctx).update((draft) => {
    if (!draft.clients[name]) throw new ControlError(`token '${name}' not found`);
    delete draft.clients[name];
    remaining = Object.keys(draft.clients).length;
  });
  audit(ctx, { actor, event: 'token.removed', name });
  return { remaining };
}

export interface RotatedToken {
  name: string;
  token: string;
  prefix: string;
  /** End of the window in which the previous token still works; null without a grace window. */
  grace_expires_at: string | null;
}

/** Mint a new token for `name`; the old one keeps working for `graceHours` (0 = never). */
export function rotateClientToken(ctx: CliContext, name: string, graceHours: number, actor: Actor): RotatedToken {
  if (name === PLAYGROUND_TOKEN_NAME && actor !== 'dashboard') {
    throw new ControlError(`token name '${PLAYGROUND_TOKEN_NAME}' is reserved for the dashboard playground`);
  }
  if (!Number.isFinite(graceHours) || graceHours < 0) throw new ControlError('grace must be 0 or more hours');
  const now = ctx.runtime.system.now();
  let rotated: ReturnType<typeof rotateToken> | undefined;
  store(ctx).update((draft) => {
    const stored = draft.clients[name];
    if (!stored) throw new ControlError(`token '${name}' not found`);
    rotated = rotateToken(ctx.runtime.crypto, stored, now, graceHours * 3_600_000);
    stored.token_hash = rotated.token_hash;
    stored.token_prefix = rotated.token_prefix;
    stored.token = undefined;
    stored.issued_at = new Date(now).toISOString();
    if (graceHours > 0 && rotated.previous_token_hash) {
      stored.previous_token_hash = rotated.previous_token_hash;
      stored.previous_token_prefix = rotated.previous_token_prefix;
      stored.grace_expires_at = rotated.grace_expires_at;
    } else {
      stored.previous_token_hash = undefined;
      stored.previous_token_prefix = undefined;
      stored.grace_expires_at = undefined;
    }
  });
  const result = rotated as ReturnType<typeof rotateToken>;
  const grace = graceHours > 0 ? result.grace_expires_at : null;
  audit(ctx, {
    actor,
    event: 'token.rotated',
    name,
    prefix: result.token_prefix,
    detail: grace ? `grace until ${grace}` : 'no grace window',
  });
  if (name === PLAYGROUND_TOKEN_NAME) {
    playgroundIssued.set(ctx.configFile, { token: result.token, prefix: result.token_prefix, at: now });
  }
  return { name, token: result.token, prefix: result.token_prefix, grace_expires_at: grace };
}

/**
 * Dashboard-only playground credential. Creates the reserved token when missing,
 * reuses the in-memory secret, and rotates it after a week or a process restart.
 */
export function preparePlaygroundToken(ctx: CliContext): { token: string; rotated: boolean } {
  const now = ctx.runtime.system.now();
  const cfg = store(ctx).read();
  const existing = cfg.clients[PLAYGROUND_TOKEN_NAME];
  const cached = playgroundIssued.get(ctx.configFile);
  if (existing && cached && cached.prefix === existing.token_prefix && now - cached.at < PLAYGROUND_ROTATE_MS) {
    return { token: cached.token, rotated: false };
  }
  if (!existing) {
    const upstreams = Object.keys(cfg.upstreams);
    const added = addToken(ctx, PLAYGROUND_TOKEN_NAME, { upstreams }, 'dashboard', { reserved: true });
    const token = added.token as string;
    playgroundIssued.set(ctx.configFile, { token, prefix: added.view.prefix ?? token.slice(0, 12), at: now });
    return { token, rotated: false };
  }
  const rotated = rotateClientToken(ctx, PLAYGROUND_TOKEN_NAME, 0, 'dashboard');
  return { token: rotated.token, rotated: true };
}

/**
 * Newest-last audit rows (token and upstream changes). With `name`, the rows
 * for that token, including those from before it was renamed.
 */
export function readAudit(ctx: CliContext, name?: string, lines = 50): AuditRow[] {
  const rows: AuditRow[] = readAuditEntries(ctx.runtime, ctx.paths).map((entry) => ({
    time: entry.ts,
    action: entry.event,
    subject: entry.name ?? '',
    actor: entry.actor,
    detail: entry.detail ?? '',
  }));
  if (!name) return rows.slice(-Math.max(1, lines));
  // Walk backwards so an old name only counts up to the rename that retired it.
  const names = new Set([name]);
  const picked: AuditRow[] = [];
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index] as AuditRow;
    if (!names.has(row.subject)) continue;
    picked.push(row);
    const from = row.action === 'token.renamed' ? /^from=(\S+)/.exec(row.detail)?.[1] : undefined;
    if (from) names.add(from);
  }
  return picked.slice(0, Math.max(1, lines)).reverse();
}
