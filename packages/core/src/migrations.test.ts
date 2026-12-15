import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfigLoader } from './config-loader';
import { CONFIG_SCHEMA_VERSION, migrateConfigRaw } from './migrations';
import { createBunRuntimeAdapters } from './runtime/bun';

const runtime = createBunRuntimeAdapters();

function tempFile(content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-migrate-'));
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, content);
  fs.chmodSync(file, 0o600);
  return file;
}

describe('config migrations', () => {
  test('v1 legacy free-lane base URL moves to the zen endpoint', () => {
    const result = migrateConfigRaw({
      schema_version: 1,
      upstream_base: 'https://opencode.ai/inference/openai/v1',
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: 'https://opencode.ai/inference/openai/v1' } },
    });
    expect(result.from).toBe(1);
    expect(result.config.schema_version).toBe(CONFIG_SCHEMA_VERSION);
    expect(result.config.upstream_base).toBe('https://opencode.ai/zen/v1');
    expect((result.config.upstreams as Record<string, Record<string, unknown>>)['opencode-free']?.base_url).toBe(
      'https://opencode.ai/zen/v1',
    );
    expect(result.applied.length).toBe(1);
  });

  test('a config without a version is treated as v1', () => {
    const result = migrateConfigRaw({ port: 7410 });
    expect(result.from).toBe(1);
    expect(result.config.schema_version).toBe(CONFIG_SCHEMA_VERSION);
  });

  test('an already-current config is untouched', () => {
    const result = migrateConfigRaw({ schema_version: CONFIG_SCHEMA_VERSION, port: 1234 });
    expect(result.applied.length).toBe(0);
    expect(result.config.port).toBe(1234);
  });

  test('a config from a newer CLI refuses with a clear error', () => {
    expect(() => migrateConfigRaw({ schema_version: CONFIG_SCHEMA_VERSION + 1 })).toThrow(/newer than this CLI/);
  });

  test('custom URLs are not rewritten', () => {
    const result = migrateConfigRaw({ upstream_base: 'https://example.com/v1' });
    expect(result.config.upstream_base).toBe('https://example.com/v1');
  });
});

describe('hot reload with last-good fallback', () => {
  test('keeps the last good config when a later edit is invalid', () => {
    const file = tempFile(JSON.stringify({ port: 7000 }));
    const loader = createConfigLoader(file, runtime);
    expect(loader.load().port).toBe(7000);
    expect(loader.error()).toBeNull();

    fs.writeFileSync(file, '{ broken');
    fs.chmodSync(file, 0o600);
    expect(loader.load().port).toBe(7000);
    expect(loader.error()).toContain('not valid JSON');

    fs.writeFileSync(file, JSON.stringify({ port: 7001 }));
    fs.chmodSync(file, 0o600);
    expect(loader.load().port).toBe(7001);
    expect(loader.error()).toBeNull();
  });

  test('a never-valid config throws', () => {
    const file = tempFile('{ broken');
    const loader = createConfigLoader(file, runtime);
    expect(() => loader.load()).toThrow(/not valid JSON/);
    expect(loader.lastGood()).toBeNull();
  });

  test('picks up edits between loads', () => {
    const file = tempFile(JSON.stringify({ port: 7000 }));
    const loader = createConfigLoader(file, runtime);
    expect(loader.load().port).toBe(7000);
    fs.writeFileSync(file, JSON.stringify({ port: 7002 }));
    fs.chmodSync(file, 0o600);
    expect(loader.load().port).toBe(7002);
  });
});
