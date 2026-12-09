import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PAIRING_PREFIX,
  type PairingRecord,
  clearPairingRecord,
  isPairingExpired,
  mintPairingSecret,
  pairingFile,
  readPairingRecord,
  verifyPairingHash,
  writePairingRecord,
} from './pairing';
import { createBunRuntimeAdapters } from './runtime/bun';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

function tempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-pair-'));
  dirs.push(dir);
  return {
    config: dir,
    data: dir,
    state: dir,
    cache: dir,
    logs: dir,
    runtime: path.join(dir, 'run'),
  };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

test('mints a prefixed nonce and a hash record', () => {
  const { nonce, record } = mintPairingSecret(runtime);
  expect(nonce.startsWith(PAIRING_PREFIX)).toBe(true);
  expect(record.hash).toBe(runtime.crypto.sha256(nonce));
  expect(JSON.stringify(record)).not.toContain(nonce);
});

test('write/read round-trips and the file is 0600', () => {
  const paths = tempPaths();
  const { nonce, record } = mintPairingSecret(runtime);
  record.expires_at = new Date(runtime.system.now() + 60_000).toISOString();
  writePairingRecord(runtime, paths, record);
  if (process.platform !== 'win32') {
    const mode = fs.statSync(pairingFile(runtime, paths)).mode & 0o777;
    expect(mode).toBe(0o600);
  }
  expect(readPairingRecord(runtime, paths)).toEqual(record);
  expect(verifyPairingHash(runtime.crypto, nonce, readPairingRecord(runtime, paths) as PairingRecord)).toBe(true);
});

test('wrong nonce and tampered hash fail closed', () => {
  const paths = tempPaths();
  const { record } = mintPairingSecret(runtime);
  record.expires_at = new Date(runtime.system.now() + 60_000).toISOString();
  writePairingRecord(runtime, paths, record);
  const stored = readPairingRecord(runtime, paths) as PairingRecord;
  expect(verifyPairingHash(runtime.crypto, `${PAIRING_PREFIX}nope`, stored)).toBe(false);
  const tampered: PairingRecord = { hash: '0'.repeat(64), expires_at: stored.expires_at };
  expect(verifyPairingHash(runtime.crypto, `${PAIRING_PREFIX}x`, tampered)).toBe(false);
});

test('expiry is detected and clearing removes the file', () => {
  const paths = tempPaths();
  const { record } = mintPairingSecret(runtime);
  record.expires_at = new Date(runtime.system.now() - 1000).toISOString();
  expect(isPairingExpired(runtime, record)).toBe(true);
  record.expires_at = new Date(runtime.system.now() + 1000).toISOString();
  expect(isPairingExpired(runtime, record)).toBe(false);
  record.expires_at = 'not-a-date';
  expect(isPairingExpired(runtime, record)).toBe(true);
  writePairingRecord(runtime, paths, record);
  clearPairingRecord(runtime, paths);
  expect(readPairingRecord(runtime, paths)).toBeNull();
  expect(() => clearPairingRecord(runtime, paths)).not.toThrow();
});

test('corrupt pairing file reads as null', () => {
  const paths = tempPaths();
  fs.mkdirSync(paths.runtime, { recursive: true });
  fs.writeFileSync(pairingFile(runtime, paths), '{broken');
  expect(readPairingRecord(runtime, paths)).toBeNull();
});
