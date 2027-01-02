import type { RuntimeCryptoPort } from './runtime/contracts';

export interface TokenRecord {
  token_hash: string;
  token_prefix: string;
}

export interface RotationRecord extends TokenRecord {
  previous_token_hash: string;
  previous_token_prefix: string;
  grace_expires_at: string;
}

export interface StoredTokenFields {
  token?: string;
  token_hash?: string;
  token_prefix?: string;
  previous_token_hash?: string;
  grace_expires_at?: string;
}

export const TOKEN_PREFIX = 'ocp_';

export function tokenHash(cryptoPort: RuntimeCryptoPort, token: string): string {
  return cryptoPort.sha256(token);
}

export function tokenPrefix(token: string): string {
  return token.slice(0, 12);
}

export function mintToken(cryptoPort: RuntimeCryptoPort, bytes = 32): { token: string } & TokenRecord {
  const token = `${TOKEN_PREFIX}${cryptoPort.randomToken(bytes)}`;
  return { token, token_hash: tokenHash(cryptoPort, token), token_prefix: tokenPrefix(token) };
}

/**
 * Rotate a credential. The previous hash keeps working until
 * `now + graceMs`, so clients can switch over without an outage.
 */
export function rotateToken(
  cryptoPort: RuntimeCryptoPort,
  stored: StoredTokenFields,
  nowMs: number,
  graceMs = 24 * 3_600_000,
): { token: string } & RotationRecord {
  const minted = mintToken(cryptoPort);
  const previous = {
    previous_token_hash: stored.token_hash ?? (stored.token ? tokenHash(cryptoPort, stored.token) : ''),
    previous_token_prefix: stored.token_prefix ?? (stored.token ? tokenPrefix(stored.token) : ''),
    grace_expires_at: new Date(nowMs + graceMs).toISOString(),
  };
  return { ...minted, token: minted.token, ...previous };
}

/** Constant-time check; supports legacy plaintext records during migration. */
export function verifyToken(
  cryptoPort: RuntimeCryptoPort,
  presented: string,
  stored: StoredTokenFields,
  nowMs?: number,
): boolean {
  if (stored.token_hash) return cryptoPort.timingSafeEqual(tokenHash(cryptoPort, presented), stored.token_hash);
  if (stored.token) return cryptoPort.timingSafeEqual(presented, stored.token);
  return false;
}

/**
 * Grace-window check: true when `presented` matches the previous hash and the
 * grace window is still open. Callers combine it with `verifyToken`.
 */
export function verifyPreviousToken(
  cryptoPort: RuntimeCryptoPort,
  presented: string,
  stored: StoredTokenFields,
  nowMs: number,
): boolean {
  if (!stored.previous_token_hash) return false;
  if (!cryptoPort.timingSafeEqual(tokenHash(cryptoPort, presented), stored.previous_token_hash)) return false;
  if (!stored.grace_expires_at) return false;
  if (stored.grace_expires_at !== 'never') {
    const grace = Date.parse(stored.grace_expires_at);
    if (!Number.isFinite(grace) || nowMs >= grace) return false;
  }
  return true;
}

export function isExpired(nowMs: number, expiresAt?: string): boolean {
  if (!expiresAt || expiresAt === 'never') return false;
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at)) return true;
  return nowMs >= at;
}

const UNITS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

/** Accepts `never`, an ISO date, or a relative span like `30d`, `12h`, `30m`. */
export function parseExpiry(nowMs: number, input: string): string | 'never' | null {
  const value = input.trim();
  if (value === 'never') return 'never';
  const relative = value.match(/^(\d+)([mhdw])$/);
  if (relative) {
    const amount = Number(relative[1]);
    const unit = UNITS[relative[2] as string] as number;
    return new Date(nowMs + amount * unit).toISOString();
  }
  const at = Date.parse(value);
  if (Number.isNaN(at)) return null;
  return new Date(at).toISOString();
}
