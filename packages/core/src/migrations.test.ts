import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfigLoader } from './config/loader';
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
    expect(result.config.upstream_base).toBeUndefined();
    expect((result.config.upstreams as Record<string, Record<string, unknown>>)['opencode-free']?.id).toBe(
      'opencodefree',
    );
    expect((result.config.upstreams as Record<string, Record<string, unknown>>)['opencode-free']?.base_url).toBe(
      'https://opencode.ai/zen/v1',
    );
    expect(result.applied.length).toBeGreaterThan(1);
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

  test('v6 upstream type openai-compatible renames to openai, preserving base URL', () => {
    const result = migrateConfigRaw({
      schema_version: 6,
      upstreams: {
        venice: { type: 'openai-compatible', base_url: 'https://api.venice.ai/api/v1', api_key: 'sk-x' },
        keep: { type: 'anthropic', base_url: 'https://api.anthropic.com/v1' },
      },
    });
    expect(result.from).toBe(6);
    expect(result.applied.map((m) => m.to)).toContain(7);
    const upstreams = result.config.upstreams as Record<string, { type: string; base_url?: string }>;
    expect(upstreams.venice?.type).toBe('openai');
    expect(upstreams.venice?.base_url).toBe('https://api.venice.ai/api/v1');
    expect(upstreams.keep?.type).toBe('anthropic');
  });

  test('v8 drops the unused per-token protocol field', () => {
    const result = migrateConfigRaw({
      schema_version: 7,
      clients: { cursor: { token_hash: 'h', protocol: 'anthropic' }, clean: { token_hash: 'h2' } },
    });
    const clients = result.config.clients as Record<string, Record<string, unknown>>;
    expect(clients.cursor?.protocol).toBeUndefined();
    expect(clients.cursor?.token_hash).toBe('h');
    expect(clients.clean).toEqual({ token_hash: 'h2' });
  });

  test('v9 replaces requires_session with session_mode', () => {
    const result = migrateConfigRaw({
      schema_version: 8,
      upstreams: {
        go: { type: 'opencode-go', requires_session: true },
        mirror: { type: 'openai', requires_session: true },
        free: { type: 'openai', requires_session: false },
      },
    });
    const upstreams = result.config.upstreams as Record<string, Record<string, unknown>>;
    expect(upstreams.go?.session_mode).toBe('auto');
    expect(upstreams.mirror?.session_mode).toBe('static');
    expect(upstreams.free?.session_mode).toBeUndefined();
    for (const cfg of Object.values(upstreams)) expect(cfg.requires_session).toBeUndefined();
  });

  test('a config from a newer CLI refuses with a clear error', () => {
    expect(() => migrateConfigRaw({ schema_version: CONFIG_SCHEMA_VERSION + 1 })).toThrow(/newer than this CLI/);
  });

  test('custom URLs are not rewritten', () => {
    const result = migrateConfigRaw({
      schema_version: 1,
      upstream_base: 'https://example.com/v1',
      upstreams: { custom: { type: 'openai-compatible', base_url: 'https://example.com/v1' } },
    });
    expect((result.config.upstreams as Record<string, Record<string, unknown>>).custom?.base_url).toBe(
      'https://example.com/v1',
    );
  });

  test('migration v3 auto-fills unique lowercase IDs from upstream names', () => {
    const result = migrateConfigRaw({
      schema_version: 2,
      upstreams: {
        'My OpenAI': { type: 'openai-compatible' },
        OpenAI: { type: 'openai-compatible' },
        'Open AI': { type: 'openai-compatible' },
        '  ---  ': { type: 'openai-compatible' },
      },
    });
    const upstreams = result.config.upstreams as Record<string, Record<string, unknown>>;
    expect(upstreams['My OpenAI']?.id).toBe('myopenai');
    expect(new Set(Object.values(upstreams).map((u) => u.id)).size).toBe(4);
    for (const u of Object.values(upstreams)) expect(String(u.id)).toMatch(/^[a-z0-9]+$/);
  });

  test('migration v5 removes dead config keys', () => {
    const result = migrateConfigRaw({
      schema_version: 4,
      upstream_base: 'https://example.com/v1',
      allowed_models: ['gpt-*'],
      defaults: { protocol: 'openai', log_level: 'debug', upstream: 'paid' },
      expose: { mode: 'local' },
      nodes: { enabled: true, sticky_ttl_ms: 1000, cooldown_ms: 1000, soft_cap_default: 5, retries: 2 },
    });
    expect(result.config.upstream_base).toBeUndefined();
    expect(result.config.allowed_models).toBeUndefined();
    expect(result.config.defaults).toEqual({ upstream: 'paid' });
    expect(result.config.expose).toBeUndefined();
    expect(result.config.nodes).toBeUndefined();
  });

  test('migration v6 drops unused keys that schema defaults used to restore', () => {
    const result = migrateConfigRaw({
      schema_version: 5,
      proxy_token: 'legacy',
      expose: { mode: 'local' },
      nodes: { enabled: true },
      ui: { port: 7410, metrics: true },
    });
    expect(result.config.proxy_token).toBeUndefined();
    expect(result.config.expose).toBeUndefined();
    expect(result.config.nodes).toBeUndefined();
    expect(result.config.ui).toEqual({ metrics: true });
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
