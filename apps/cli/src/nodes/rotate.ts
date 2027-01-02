import {
  NODE_TOKEN_DEFAULT_TTL_MS,
  type NodeTokenEnrollment,
  appendAudit,
  clearNodeTokenSeen,
  createConfigStore,
  encodeNodeTokenEnrollment,
  hostIdFromFingerprint,
  mintToken,
  parseExpiry,
  readNodeTokenSeen,
  tokenPrefix,
} from '@ocproxy/core';
import type { CliContext } from '../types';
import { resolveUpstreamNames, unknownUpstreamError } from '../upstream/names';
import { nodeInfoPayload } from './info';

export type MintNodeTokenInput = {
  /** Optional client name; auto-generated when omitted (always a new client). */
  name?: string;
  /** Reachable worker base URL for the enrollment (primary will call this). */
  url: string;
  upstreams?: string[];
  allowed_models?: string[];
  denied_models?: string[];
  label?: string;
  /**
   * Expiry: ISO duration like `30d`, `never`, or omit for default 30 days.
   */
  expires?: string;
  /** Copy allowlist from an existing node-session client (mint-new, do not replace). */
  from?: string;
  actor?: 'cli' | 'dashboard';
};

export type MintNodeTokenResult = {
  name: string;
  token: string;
  enrollment: string;
  payload: NodeTokenEnrollment;
  prefix: string;
  issued_at: string;
  expires_at: string;
  host_id: string;
};

/** Default narrow allowlist for a new enrollment token when the caller omits upstreams. */
export function defaultNodeTokenUpstreams(cfg: {
  defaults?: { upstream?: string };
  upstreams: Record<string, unknown>;
}): string[] {
  const names = Object.keys(cfg.upstreams);
  if (names.includes('opencode-free')) return ['opencode-free'];
  if (cfg.defaults?.upstream && names.includes(cfg.defaults.upstream)) return [cfg.defaults.upstream];
  return names.slice(0, 1);
}

function cleanModels(list: string[] | undefined): string[] | undefined {
  if (list === undefined) return undefined;
  const out = [...new Set(list.map((item) => item.trim()).filter(Boolean))];
  return out.length ? out : undefined;
}

function resolveExpiresAt(ctx: CliContext, expires?: string): string {
  const now = ctx.runtime.system.now();
  if (!expires || !expires.trim()) {
    return new Date(now + NODE_TOKEN_DEFAULT_TTL_MS).toISOString();
  }
  const raw = expires.trim();
  if (raw === 'never') return 'never';
  const parsed = parseExpiry(now, raw);
  if (!parsed) throw new Error(`invalid --expires '${raw}' (use 30d, 12h, never, …)`);
  return parsed;
}

/**
 * Mint a **new** node-session client token (`nodes rotate`). Never replaces an existing client.
 * Multiple node-session clients coexist.
 */
export function mintNodeToken(ctx: CliContext, input: MintNodeTokenInput): MintNodeTokenResult {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const cfg = store.read();

  let template: (typeof cfg.clients)[string] | undefined;
  if (input.from) {
    template = cfg.clients[input.from];
    if (!template?.node_link) throw new Error(`enrollment client '${input.from}' not found`);
  }

  const minted = mintToken(ctx.runtime.crypto);
  const name =
    input.name?.trim() ||
    `ns_${tokenPrefix(minted.token).replace(/^ocp_/, '')}_${ctx.runtime.system.now().toString(36).slice(-4)}`;
  if (cfg.clients[name]) throw new Error(`client '${name}' already exists`);

  const requested =
    input.upstreams && input.upstreams.length > 0
      ? input.upstreams
      : template
        ? undefined
        : defaultNodeTokenUpstreams(cfg);
  if (requested) {
    const problem = unknownUpstreamError(requested, cfg.upstreams);
    if (problem) throw new Error(problem);
  }
  const resolved = requested
    ? resolveUpstreamNames(requested, cfg.upstreams).kept
    : (template?.upstreams ?? (template?.upstream ? [template.upstream] : defaultNodeTokenUpstreams(cfg)));

  const issued_at = new Date(ctx.runtime.system.now()).toISOString();
  const expires_at = resolveExpiresAt(ctx, input.expires);
  const host_id = hostIdFromFingerprint(nodeInfoPayload(ctx.runtime));
  const allowed_models =
    input.allowed_models !== undefined ? cleanModels(input.allowed_models) : template?.allowed_models;
  const denied_models = input.denied_models !== undefined ? cleanModels(input.denied_models) : template?.denied_models;

  store.update((draft) => {
    draft.clients[name] = {
      token_hash: minted.token_hash,
      token_prefix: minted.token_prefix,
      scopes: ['proxy'],
      upstreams: resolved,
      upstream: resolved?.[0],
      allowed_models,
      denied_models,
      rate_limit: template?.rate_limit,
      issued_at,
      expires_at,
      // Config flag name is stable on disk (`node_link`).
      node_link: true,
    };
  });

  appendAudit(ctx.runtime, {
    actor: input.actor ?? 'cli',
    event: 'token.created',
    name,
    prefix: minted.token_prefix,
    detail: 'nodes.rotate',
  });

  const payload: NodeTokenEnrollment = {
    v: 1,
    kind: 'ocproxy-node-link',
    url: input.url,
    token: minted.token,
    host_id,
    expires_at,
  };
  if (input.label) payload.label = input.label;

  return {
    name,
    token: minted.token,
    enrollment: encodeNodeTokenEnrollment(payload),
    payload,
    prefix: minted.token_prefix,
    issued_at,
    expires_at,
    host_id,
  };
}

export interface NodeTokenClientView {
  name: string;
  prefix: string;
  upstreams: string[];
  scopes: string[];
  allowed_models?: string[];
  denied_models?: string[];
  rate_limit_rpm?: number;
  last_used_at: number | null;
  issued_at: string | null;
  expires_at: string | null;
}

export function listNodeTokenClients(ctx: CliContext): NodeTokenClientView[] {
  const cfg = createConfigStore(ctx.configFile, ctx.runtime).read();
  const seen = readNodeTokenSeen(ctx.runtime);
  return Object.entries(cfg.clients)
    .filter(([, client]) => client.node_link)
    .map(([name, client]) => {
      const rpm = client.rate_limit?.requests_per_minute;
      return {
        name,
        prefix: client.token_prefix ?? '—',
        upstreams: client.upstreams ?? (client.upstream ? [client.upstream] : []),
        scopes: client.scopes ?? ['proxy'],
        allowed_models: client.allowed_models,
        denied_models: client.denied_models,
        rate_limit_rpm: typeof rpm === 'number' ? rpm : undefined,
        last_used_at: seen[name] ?? null,
        issued_at: client.issued_at ?? null,
        expires_at: client.expires_at ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface UpdateNodeTokenInput {
  upstreams?: string[];
  allowed_models?: string[];
  denied_models?: string[];
  expires?: string;
  actor?: 'cli' | 'dashboard';
}

/** Edit an existing node-session credential's allowlists or expiry. */
export function updateNodeTokenClient(ctx: CliContext, name: string, input: UpdateNodeTokenInput): NodeTokenClientView {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const cfg = store.read();
  const existing = cfg.clients[name];
  if (!existing?.node_link) throw new Error(`enrollment client '${name}' not found`);
  let resolved: string[] | undefined;
  if (input.upstreams !== undefined) {
    if (input.upstreams.length === 0) throw new Error('pick at least one provider');
    const problem = unknownUpstreamError(input.upstreams, cfg.upstreams);
    if (problem) throw new Error(problem);
    resolved = resolveUpstreamNames(input.upstreams, cfg.upstreams).kept;
    if (resolved.length === 0) throw new Error('pick at least one provider');
  }
  const expires_at = input.expires !== undefined ? resolveExpiresAt(ctx, input.expires) : undefined;
  store.update((draft) => {
    const target = draft.clients[name];
    if (!target) return;
    if (resolved) {
      target.upstreams = resolved;
      target.upstream = resolved[0];
    }
    if (input.allowed_models !== undefined) target.allowed_models = cleanModels(input.allowed_models);
    if (input.denied_models !== undefined) target.denied_models = cleanModels(input.denied_models);
    if (expires_at !== undefined) target.expires_at = expires_at;
  });
  appendAudit(ctx.runtime, {
    actor: input.actor ?? 'cli',
    event: 'token.updated',
    name,
    detail: 'nodes.rotate',
  });
  const updated = listNodeTokenClients(ctx).find((row) => row.name === name);
  if (!updated) throw new Error(`enrollment client '${name}' not found`);
  return updated;
}

export function revokeNodeTokenClient(ctx: CliContext, name: string): { ok: boolean; missing?: boolean } {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const client = store.read().clients[name];
  if (!client) return { ok: true, missing: true };
  if (!client.node_link) throw new Error('not a node enrollment credential');
  store.update((draft) => {
    delete draft.clients[name];
  });
  clearNodeTokenSeen(ctx.runtime, name);
  appendAudit(ctx.runtime, { actor: 'cli', event: 'token.removed', name, detail: 'nodes.rotate' });
  return { ok: true };
}
