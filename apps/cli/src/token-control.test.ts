import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type PathSet, isExpired, loadConfig, verifyPreviousToken, verifyToken } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { ControlError } from './control';
import { expiryOrThrow, rotateClientToken } from './token-control';
import type { CliContext } from './types';

const dirs: string[] = [];
const runtime = createBunRuntimeAdapters();
const OLD = 'ocp_old_token_value';

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function home(): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-token-'));
  dirs.push(root);
  const paths: PathSet = {
    config: path.join(root, 'config'),
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'state', 'logs'),
    runtime: path.join(root, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(paths.config, 'config.json');
  const clients = { alice: { token_hash: runtime.crypto.sha256(OLD), token_prefix: OLD.slice(0, 12) } };
  fs.writeFileSync(configFile, JSON.stringify({ clients }), { mode: 0o600 });
  return { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
}

describe('token control', () => {
  test('relative expiry is stored as a date, not the raw string', () => {
    const now = Date.parse('2026-12-28T00:00:00Z');
    expect(expiryOrThrow(now, '30d')).toBe('2027-01-27T00:00:00.000Z');
    expect(expiryOrThrow(now, '')).toBe('never');
    expect(isExpired(now, expiryOrThrow(now, '30d'))).toBe(false);
    expect(() => expiryOrThrow(now, 'soon')).toThrow(ControlError);
  });

  test('rotate keeps the old token working for the grace window', () => {
    const ctx = home();
    const rotated = rotateClientToken(ctx, 'alice', 24, 'dashboard');
    const stored = loadConfig(ctx.configFile, ctx.runtime).clients.alice;
    if (!stored) throw new Error('missing client');
    const now = Date.now();
    expect(verifyToken(runtime.crypto, rotated.token, stored)).toBe(true);
    expect(verifyPreviousToken(runtime.crypto, OLD, stored, now)).toBe(true);
    expect(verifyPreviousToken(runtime.crypto, OLD, stored, now + 25 * 3_600_000)).toBe(false);
    expect(rotated.grace_expires_at).not.toBeNull();
  });

  test('rotate with no grace clears the previous token', () => {
    const ctx = home();
    rotateClientToken(ctx, 'alice', 24, 'cli');
    rotateClientToken(ctx, 'alice', 0, 'cli');
    const stored = loadConfig(ctx.configFile, ctx.runtime).clients.alice;
    expect(stored?.previous_token_hash).toBeUndefined();
    expect(stored?.grace_expires_at).toBeUndefined();
  });

  test('unknown token and bad grace are ControlErrors', () => {
    const ctx = home();
    expect(() => rotateClientToken(ctx, 'nobody', 24, 'cli')).toThrow(ControlError);
    expect(() => rotateClientToken(ctx, 'alice', -1, 'cli')).toThrow(ControlError);
  });
});
