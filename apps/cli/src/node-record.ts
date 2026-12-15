import type { NodeFingerprint } from './node-info';

/** One enrolled worker session token stored on the primary. */
export type NodeEnrolledToken = {
  token: string;
  prefix?: string;
  enrolled_at?: string;
  expires_at?: string;
};

export interface NodeRecord {
  name: string;
  url: string;
  /** @deprecated Prefer `tokens`; kept for older nodes.json. */
  token?: string;
  /** Multiple enrolled session tokens for the same worker host. */
  tokens?: NodeEnrolledToken[];
  /** Stable public host id (fingerprint) for dedupe. */
  host_id?: string;
  label?: string;
  enabled: boolean;
  softCap: number;
  usedToday: number;
  cooldownUntil: number;
  lastProbe?: { at: number; ok: boolean; detail: string };
  lastError?: string;
  /** Compact host fingerprint from worker `GET /api/node-info`. */
  fingerprint?: NodeFingerprint;
  /** Optional provenance when a worker's children are imported later. */
  parent?: string;
  via?: string;
}

/** All bearer tokens for a node (tokens[] + legacy token). */
export function nodeBearerTokens(node: NodeRecord): string[] {
  const out: string[] = [];
  if (Array.isArray(node.tokens)) {
    for (const row of node.tokens) {
      if (row?.token && !out.includes(row.token)) out.push(row.token);
    }
  }
  if (node.token && !out.includes(node.token)) out.push(node.token);
  return out;
}

export function primaryNodeToken(node: NodeRecord): string | undefined {
  return nodeBearerTokens(node)[0];
}

export function addEnrolledToken(node: NodeRecord, entry: NodeEnrolledToken): void {
  const tokens = Array.isArray(node.tokens) ? [...node.tokens] : [];
  if (node.token && !tokens.some((t) => t.token === node.token)) {
    tokens.unshift({ token: node.token, prefix: node.token.slice(0, 12) });
  }
  if (!tokens.some((t) => t.token === entry.token)) tokens.push(entry);
  node.tokens = tokens;
  node.token = tokens[0]?.token;
}
