import type { PathSet } from './paths';
import type { RuntimeAdapters } from './runtime/contracts';

/**
 * Ephemeral pairing secret for the dashboard.
 *
 * `pair` mints a nonce per run; only its hash reaches the dashboard process,
 * through a `0600` runtime file. Nothing is written to config. The dashboard
 * deletes the file as soon as it has loaded the hash, so a restart invalidates
 * every printed link, and `?pair=<nonce>` is single-use with a short TTL.
 */

export interface PairingRecord {
  /** sha256 hex digest of the nonce. */
  hash: string;
  /** ISO timestamp after which the nonce is refused. */
  expires_at: string;
}

export const PAIRING_TTL_MS = 5 * 60 * 1000;
export const PAIRING_PREFIX = 'ocpair_';

export function pairingFile(runtime: RuntimeAdapters, paths: PathSet): string {
  return runtime.path.join(paths.runtime, 'pairing.json');
}

/** Mint a fresh nonce and its stored record (never persist the nonce). */
export function mintPairingSecret(runtime: RuntimeAdapters): { nonce: string; record: PairingRecord } {
  const nonce = `${PAIRING_PREFIX}${runtime.crypto.randomToken(32)}`;
  return { nonce, record: { hash: runtime.crypto.sha256(nonce), expires_at: '' } };
}

/** Write a pairing record atomically with `0600` permissions. */
export function writePairingRecord(runtime: RuntimeAdapters, paths: PathSet, record: PairingRecord): void {
  const file = pairingFile(runtime, paths);
  runtime.fs.mkdirp(paths.runtime);
  runtime.fs.writeText(file, `${JSON.stringify(record, null, 2)}\n`);
  runtime.fs.chmod(file, 0o600);
}

export function readPairingRecord(runtime: RuntimeAdapters, paths: PathSet): PairingRecord | null {
  const file = pairingFile(runtime, paths);
  if (runtime.fs.statKind(file) !== 'file') return null;
  try {
    const parsed = JSON.parse(runtime.fs.readText(file)) as Partial<PairingRecord>;
    if (typeof parsed.hash !== 'string' || typeof parsed.expires_at !== 'string') return null;
    return { hash: parsed.hash, expires_at: parsed.expires_at };
  } catch {
    return null;
  }
}

export function clearPairingRecord(runtime: RuntimeAdapters, paths: PathSet): void {
  const file = pairingFile(runtime, paths);
  if (runtime.fs.statKind(file) === 'file') runtime.fs.deleteFile(file);
}

export function isPairingExpired(runtime: RuntimeAdapters, record: PairingRecord): boolean {
  const at = Date.parse(record.expires_at);
  return Number.isNaN(at) || runtime.system.now() >= at;
}

/** Constant-time hash comparison; expiry is checked by the caller. */
export function verifyPairingHash(
  cryptoPort: RuntimeAdapters['crypto'],
  nonce: string,
  record: PairingRecord,
): boolean {
  if (!nonce || !record.hash) return false;
  return cryptoPort.timingSafeEqual(cryptoPort.sha256(nonce), record.hash);
}
