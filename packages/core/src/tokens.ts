import type { RuntimeCryptoPort } from './runtime/contracts';

export interface TokenRecord {
  token_hash: string;
  token_prefix: string;
}

export interface StoredTokenFields {
  token?: string;
  token_hash?: string;
  token_prefix?: string;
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

/** Constant-time check; supports legacy plaintext records during migration. */
export function verifyToken(cryptoPort: RuntimeCryptoPort, presented: string, stored: StoredTokenFields): boolean {
  if (stored.token_hash) return cryptoPort.timingSafeEqual(tokenHash(cryptoPort, presented), stored.token_hash);
  if (stored.token) return cryptoPort.timingSafeEqual(presented, stored.token);
  return false;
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
