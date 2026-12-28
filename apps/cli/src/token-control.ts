import { appendAudit, createConfigStore, parseExpiry, rotateToken } from '@ocproxy/core';
import { ControlError } from './control';
import type { CliContext } from './types';

/**
 * Client-token operations shared by `ocproxy token` / `policy client` and the
 * dashboard API. Nothing here prints or exits.
 */

export const DEFAULT_GRACE_HOURS = 24;

/** `never`, an ISO date, or a span like `30d` / `12h` / `30m`, as a stored `expires_at`. */
export function expiryOrThrow(nowMs: number, raw: string): string {
  const value = raw.trim() || 'never';
  const parsed = parseExpiry(nowMs, value);
  if (!parsed) throw new ControlError(`invalid expiry '${raw}' (use never, an ISO date, or 30d/12h/30m)`);
  return parsed;
}

export interface RotatedToken {
  name: string;
  token: string;
  prefix: string;
  /** End of the window in which the previous token still works; null without a grace window. */
  grace_expires_at: string | null;
}

/** Mint a new token for `name`; the old one keeps working for `graceHours` (0 = never). */
export function rotateClientToken(
  ctx: CliContext,
  name: string,
  graceHours: number,
  actor: 'cli' | 'dashboard',
): RotatedToken {
  if (!Number.isFinite(graceHours) || graceHours < 0) throw new ControlError('grace must be 0 or more hours');
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const now = ctx.runtime.system.now();
  let rotated: ReturnType<typeof rotateToken> | undefined;
  store.update((draft) => {
    const stored = draft.clients[name];
    if (!stored) throw new ControlError(`client '${name}' not found`);
    rotated = rotateToken(ctx.runtime.crypto, stored, now, graceHours * 3_600_000);
    stored.token_hash = rotated.token_hash;
    stored.token_prefix = rotated.token_prefix;
    stored.token = undefined;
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
  appendAudit(ctx.runtime, {
    actor,
    event: 'token.rotated',
    name,
    prefix: result.token_prefix,
    detail: grace ? `grace until ${grace}` : 'no grace window',
  });
  return { name, token: result.token, prefix: result.token_prefix, grace_expires_at: grace };
}
