import {
  type NodeLinkEnrollment,
  appendAudit,
  clearNodeLinkSeen,
  createConfigStore,
  encodeNodeLinkEnrollment,
  mintToken,
  readNodeLinkSeen,
} from '@ocproxy/core';
import type { CliContext } from './types';
import { resolveUpstreamNames, unknownUpstreamError } from './upstream-names';

export type MintNodeLinkInput = {
  name: string;
  /** Reachable worker base URL for the enrollment (primary will call this). */
  url: string;
  upstreams?: string[];
  label?: string;
  /** When true, rotate an existing node_link client instead of creating. */
  rotate?: boolean;
  actor?: 'cli' | 'dashboard';
};

export type MintNodeLinkResult = {
  name: string;
  token: string;
  enrollment: string;
  payload: NodeLinkEnrollment;
  prefix: string;
};

/** Default narrow allowlist for a new link token when the caller omits upstreams. */
export function defaultNodeLinkUpstreams(cfg: { defaults?: { upstream?: string }; upstreams: Record<string, unknown> }): string[] {
  const names = Object.keys(cfg.upstreams);
  if (names.includes('opencode-free')) return ['opencode-free'];
  if (cfg.defaults?.upstream && names.includes(cfg.defaults.upstream)) return [cfg.defaults.upstream];
  return names.slice(0, 1);
}

export function mintNodeLinkCredential(ctx: CliContext, input: MintNodeLinkInput): MintNodeLinkResult {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const cfg = store.read();
  const existing = cfg.clients[input.name];
  if (input.rotate) {
    if (!existing) throw new Error(`link client '${input.name}' not found`);
    if (!existing.node_link) throw new Error(`client '${input.name}' is not a node-link credential`);
  } else if (existing) {
    throw new Error(`client '${input.name}' already exists`);
  }

  const requested =
    input.upstreams && input.upstreams.length > 0 ? input.upstreams : input.rotate ? undefined : defaultNodeLinkUpstreams(cfg);
  if (requested) {
    const problem = unknownUpstreamError(requested, cfg.upstreams);
    if (problem) throw new Error(problem);
  }
  const resolved = requested ? resolveUpstreamNames(requested, cfg.upstreams).kept : existing?.upstreams;

  const minted = mintToken(ctx.runtime.crypto);
  store.update((draft) => {
    if (input.rotate) {
      const client = draft.clients[input.name];
      if (!client) return;
      client.previous_token_hash = client.token_hash;
      client.previous_token_prefix = client.token_prefix;
      client.grace_expires_at = new Date(ctx.runtime.system.now() + 24 * 3600_000).toISOString();
      client.token_hash = minted.token_hash;
      client.token_prefix = minted.token_prefix;
      client.token = undefined;
      client.node_link = true;
      client.scopes = ['proxy'];
      if (resolved) {
        client.upstreams = resolved;
        client.upstream = resolved[0];
      }
      return;
    }
    draft.clients[input.name] = {
      token_hash: minted.token_hash,
      token_prefix: minted.token_prefix,
      scopes: ['proxy'],
      protocol: 'openai',
      upstreams: resolved,
      upstream: resolved?.[0],
      expires_at: 'never',
      node_link: true,
    };
  });

  appendAudit(ctx.runtime, {
    actor: input.actor ?? 'cli',
    event: input.rotate ? 'token.rotated' : 'token.created',
    name: input.name,
    prefix: minted.token_prefix,
    detail: 'node_link',
  });

  const payload: NodeLinkEnrollment = {
    v: 1,
    kind: 'ocproxy-node-link',
    name: input.name,
    url: input.url,
    token: minted.token,
  };
  if (input.label) payload.label = input.label;

  return {
    name: input.name,
    token: minted.token,
    enrollment: encodeNodeLinkEnrollment(payload),
    payload,
    prefix: minted.token_prefix,
  };
}

export function listNodeLinkClients(ctx: CliContext): Array<{
  name: string;
  prefix: string;
  upstreams: string[];
  scopes: string[];
  allowed_models?: string[];
  denied_models?: string[];
  rate_limit_rpm?: number;
  last_used_at: number | null;
}> {
  const cfg = createConfigStore(ctx.configFile, ctx.runtime).read();
  const seen = readNodeLinkSeen(ctx.runtime);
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
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function revokeNodeLinkClient(ctx: CliContext, name: string): { ok: boolean; missing?: boolean } {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const client = store.read().clients[name];
  if (!client) return { ok: true, missing: true };
  if (!client.node_link) throw new Error('not a node enrollment credential');
  store.update((draft) => {
    delete draft.clients[name];
  });
  clearNodeLinkSeen(ctx.runtime, name);
  appendAudit(ctx.runtime, { actor: 'cli', event: 'token.removed', name, detail: 'node_link' });
  return { ok: true };
}
