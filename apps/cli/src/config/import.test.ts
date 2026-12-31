import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_SCHEMA_VERSION, type PathSet, loadConfig, redactConfig } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { ControlError } from '../control';
import type { CliContext } from '../types';
import { importConfig } from './import';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const SEED = {
  port: 7410,
  ui: { token_hash: 'ui-hash' },
  clients: {
    alice: { token_hash: 'alice-hash', scopes: ['proxy'] },
    bob: { token_hash: 'bob-hash', scopes: ['proxy'] },
  },
};

function home(): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-import-'));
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
  fs.writeFileSync(configFile, JSON.stringify(SEED), { mode: 0o600 });
  return { runtime: createBunRuntimeAdapters(), paths, configFile, flags: {}, opts: { quiet: true } };
}

function exported(ctx: CliContext): Record<string, unknown> {
  return redactConfig(loadConfig(ctx.configFile, ctx.runtime)) as Record<string, unknown>;
}

describe('config import', () => {
  test('a redacted export round-trips without touching token hashes', () => {
    const ctx = home();
    const file = exported(ctx);
    (file as { port: number }).port = 7411;
    for (const merge of [true, false]) {
      const plan = importConfig(ctx, file, { merge });
      expect(plan.kept).toContain('clients.alice.token_hash');
      expect(plan.kept).toContain('ui.token_hash');
      const after = loadConfig(ctx.configFile, ctx.runtime);
      expect(after.port).toBe(7411);
      expect(after.clients.alice?.token_hash).toBe('alice-hash');
      expect(after.clients.bob?.token_hash).toBe('bob-hash');
      expect(after.ui?.token_hash).toBe('ui-hash');
    }
  });

  test('merge keeps tokens the file does not mention; replace drops them', () => {
    const ctx = home();
    const partial = { clients: { alice: { token_hash: '***', scopes: ['proxy'] } } };
    importConfig(ctx, partial, { merge: true });
    expect(Object.keys(loadConfig(ctx.configFile, ctx.runtime).clients).sort()).toEqual(['alice', 'bob']);
    importConfig(ctx, partial, { merge: false });
    const after = loadConfig(ctx.configFile, ctx.runtime);
    expect(Object.keys(after.clients)).toEqual(['alice']);
    expect(after.clients.alice?.token_hash).toBe('alice-hash');
  });

  test('a real value in the file replaces the current one', () => {
    const ctx = home();
    importConfig(ctx, { clients: { alice: { token_hash: 'new-hash' } } }, { merge: true });
    expect(loadConfig(ctx.configFile, ctx.runtime).clients.alice?.token_hash).toBe('new-hash');
  });

  test('a redacted value with nothing to keep is refused and nothing is written', () => {
    const ctx = home();
    const before = fs.readFileSync(ctx.configFile, 'utf8');
    expect(() => importConfig(ctx, { clients: { carol: { token_hash: '***' } } }, { merge: true })).toThrow(
      /clients\.carol\.token_hash/,
    );
    expect(() => importConfig(ctx, { clients: { carol: { token_hash: '***' } } }, { merge: true })).toThrow(
      ControlError,
    );
    expect(fs.readFileSync(ctx.configFile, 'utf8')).toBe(before);
  });

  test('dry run reports changes without writing', () => {
    const ctx = home();
    const before = fs.readFileSync(ctx.configFile, 'utf8');
    const plan = importConfig(ctx, { port: 7499 }, { merge: true, dryRun: true });
    expect(plan.changed).toEqual(['port']);
    expect(fs.readFileSync(ctx.configFile, 'utf8')).toBe(before);
  });

  test('import keeps failover settings from the file', () => {
    const ctx = home();
    importConfig(ctx, { failover: { enabled: false, max_retries: 7 } }, { merge: true });
    expect(loadConfig(ctx.configFile, ctx.runtime).failover).toEqual({ enabled: false, max_retries: 7 });
  });

  test('invalid config is a ControlError', () => {
    const ctx = home();
    expect(() => importConfig(ctx, { port: 'nope' }, { merge: true })).toThrow(ControlError);
    expect(() => importConfig(ctx, [], { merge: true })).toThrow(ControlError);
  });

  test('import refuses a schema_version this CLI does not support', () => {
    const ctx = home();
    const before = fs.readFileSync(ctx.configFile, 'utf8');
    expect(() => importConfig(ctx, { schema_version: 8, port: 7410 }, { merge: true })).toThrow(/schema_version/);
    expect(() => importConfig(ctx, { schema_version: 8, port: 7410 }, { merge: false })).toThrow(ControlError);
    expect(fs.readFileSync(ctx.configFile, 'utf8')).toBe(before);
    expect(loadConfig(ctx.configFile, ctx.runtime).schema_version).toBe(CONFIG_SCHEMA_VERSION);
  });
});
