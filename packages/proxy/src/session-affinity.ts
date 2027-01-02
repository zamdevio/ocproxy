/**
 * Per-conversation session affinity resolver for OpenCode Go and OpenCode Console
 * clients that cannot send custom headers.
 *
 * Resolution order (called from handler.ts before applyAuth):
 *
 * 1. Explicit client hint. Reuse x-opencode-session from the incoming request,
 *    or a session_id body field. Validate the ses_ shape where applicable.
 *
 * 2. Static override wins. If the upstream has an explicit session or a custom
 *    x-opencode-session header, never derive — keep current behavior.
 *
 * 3. Content fingerprint fallback. Hash the system prompt plus the first user
 *    message and map the digest to a generated ses_... ID in a bounded in-memory
 *    TTL map (evict oldest, expire idle entries). Cursor resends the full history
 *    each turn, so the first user turn stays stable within a conversation.
 *
 * Scope: enabled by default for opencode-go and opencode-console (derived IDs are
 * a cache optimization on Console), and off for other types unless configured.
 * `session_mode` overrides the default: auto, static (hint/static only), or off.
 * Non-Go/Console upstreams are untouched.
 */

import { createHash } from 'node:crypto';
import type { SessionMode, UpstreamConfig } from '@ocproxy/core';

const SESSION_PREFIX = 'ses_';

// In-memory TTL map: derived session ID → last-seen timestamp (ms).
// Bound to 1024 entries, evict oldest; idle entries expire after 30 minutes.
const sessionTable = new Map<string, number>();
const MAX_ENTRIES = 1024;
const IDLE_MS = 30 * 60 * 1000;

function deriveSessionId(systemPrompt: string | undefined, firstUserMsg: string | undefined): string {
  const combined = `${systemPrompt ?? ''}\u0000${firstUserMsg ?? ''}`;
  return `${SESSION_PREFIX}${createHash('sha256').update(combined).digest('hex').slice(0, 16)}`;
}

function pruneSessionTable(now: number): void {
  for (const [id, ts] of sessionTable) {
    if (now - ts > IDLE_MS) sessionTable.delete(id);
  }
  if (sessionTable.size > MAX_ENTRIES) {
    const entries = [...sessionTable.entries()].sort((a, b) => b[1] - a[1]);
    sessionTable.clear();
    for (const [id, ts] of entries.slice(0, MAX_ENTRIES)) sessionTable.set(id, ts);
  }
}

export function defaultSessionMode(type: string | undefined): SessionMode {
  return type === 'opencode-go' || type === 'opencode-console' ? 'auto' : 'off';
}

/** Effective session mode: explicit config wins, else the provider type default. */
export function sessionModeOf(cfg: Pick<UpstreamConfig, 'type' | 'session_mode'>): SessionMode {
  return cfg.session_mode ?? defaultSessionMode(cfg.type);
}

/**
 * Resolve a session ID for the given request and upstream config.
 *
 * Returns the session ID to set on the outbound request, or null if the
 * upstream has no session override and no data to derive one from.
 */
export function resolveSession(
  upstreamCfg: UpstreamConfig,
  req: Request,
  systemPrompt?: string,
  firstUserMsg?: string,
): string | null {
  // Step 1: explicit client hint from the incoming request.
  const clientHint = req.headers.get('x-opencode-session');
  if (clientHint?.startsWith(SESSION_PREFIX)) return clientHint;

  // Step 2: static override wins over derivation.
  if (upstreamCfg.session) return upstreamCfg.session;

  // Step 3: content fingerprint fallback.
  if (systemPrompt !== undefined || firstUserMsg !== undefined) {
    const now = Date.now();
    pruneSessionTable(now);
    const derived = deriveSessionId(systemPrompt, firstUserMsg);
    sessionTable.set(derived, now);
    return derived;
  }

  return null;
}
