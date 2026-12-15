import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from './config';
import { createConfigStore } from './config-store';
import { createBunRuntimeAdapters } from './runtime/bun';
import { type SecretsRecord, applySecrets, readSecrets, secretsFileFor, splitSecrets, writeSecrets } from './secrets';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-secrets-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('secrets split', () => {
  test('splitSecrets extracts every secret field and keeps hashes in config', () => {
    const { config, secrets } = splitSecrets({
      proxy_token: 'legacy',
      ui: { token: 'admin-plain', token_hash: 'abc' },
      identity: { authorization: 'Bearer x', user_agent: 'ua' },
      clients: { a: { token: 'plain', token_hash: 'h1' }, b: { token_hash: 'h2' } },
      upstreams: { go: { type: 'opencode-go', api_key: 'k', session: 's' } },
    });
    const expected: SecretsRecord = {
      proxy_token: 'legacy',
      ui: { token: 'admin-plain' },
      identity: { authorization: 'Bearer x' },
      clients: { a: { token: 'plain' } },
      upstreams: { go: { api_key: 'k', session: 's' } },
    };
    expect(secrets).toEqual(expected);
    const configRecord = config as unknown as Record<string, Record<string, unknown>>;
    expect(configRecord.ui?.token).toBeUndefined();
    expect(configRecord.ui?.token_hash).toBe('abc');
    expect(configRecord.identity?.user_agent).toBe('ua');
    expect(configRecord.identity?.authorization).toBeUndefined();
    expect((configRecord.clients?.a as Record<string, unknown> | undefined)?.token_hash).toBe('h1');
    expect((configRecord.clients?.a as Record<string, unknown> | undefined)?.token).toBeUndefined();
    expect((configRecord.upstreams?.go as Record<string, unknown> | undefined)?.type).toBe('opencode-go');
    expect((configRecord.upstreams?.go as Record<string, unknown> | undefined)?.api_key).toBeUndefined();
  });

  test('applySecrets fills unset fields and never clobbers the config', () => {
    const merged = applySecrets(
      { upstreams: { go: { type: 'opencode-go' } } },
      { upstreams: { go: { api_key: 'from-secrets' } } },
    );
    expect((merged.upstreams as Record<string, Record<string, unknown>>).go?.api_key).toBe('from-secrets');
    // config wins during migration: a plaintext api_key still in config.json
    const migrated = applySecrets(
      { upstreams: { go: { type: 'opencode-go', api_key: 'still-in-config' } } },
      { upstreams: { go: { api_key: 'from-secrets' } } },
    );
    expect((migrated.upstreams as Record<string, Record<string, unknown>>).go?.api_key).toBe('still-in-config');
  });

  test('the secrets file is 0600 and survives round-trips', () => {
    const dir = tempDir();
    const file = path.join(dir, 'secrets.json');
    writeSecrets(runtime, file, { upstreams: { go: { api_key: 'k' } } });
    if (process.platform !== 'win32') {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(readSecrets(runtime, file)).toEqual({ upstreams: { go: { api_key: 'k' } } });
  });

  test('a store write moves secrets out of config.json and reload still sees them', () => {
    const dir = tempDir();
    const file = path.join(dir, 'config.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        upstreams: { go: { type: 'opencode-go', api_key: 'k' } },
        clients: { c1: { token_hash: 'h' } },
      }),
    );
    fs.chmodSync(file, 0o600);
    const store = createConfigStore(file, runtime);
    store.update((draft) => {
      const go = draft.upstreams.go;
      if (go) go.api_key = 'rotated';
    });
    // config.json no longer carries the credential
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(raw.upstreams.go.api_key).toBeUndefined();
    expect(raw.upstreams.go.type).toBe('opencode-go');
    // secrets.json has it, with 0600
    const secretsFile = secretsFileFor(file, runtime);
    expect(readSecrets(runtime, secretsFile).upstreams?.go).toEqual({ api_key: 'rotated' });
    if (process.platform !== 'win32') {
      expect(fs.statSync(secretsFile).mode & 0o777).toBe(0o600);
    }
    // and load overlays it back for readers
    expect(loadConfig(file, runtime).upstreams.go?.api_key).toBe('rotated');
  });

  test('unsetting a secret removes it from the secrets file', () => {
    const dir = tempDir();
    const file = path.join(dir, 'config.json');
    fs.writeFileSync(file, JSON.stringify({ upstreams: { go: { type: 'opencode-go', api_key: 'k' } } }));
    fs.chmodSync(file, 0o600);
    const store = createConfigStore(file, runtime);
    store.unset('upstreams.go.api_key');
    expect(readSecrets(runtime, secretsFileFor(file, runtime)).upstreams?.go?.api_key).toBeUndefined();
    expect(loadConfig(file, runtime).upstreams.go?.api_key).toBeUndefined();
  });

  test('legacy config migration: plaintext secrets keep working, then move on write', () => {
    const dir = tempDir();
    const file = path.join(dir, 'config.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        upstreams: { go: { type: 'opencode-go', api_key: 'legacy-k' } },
        clients: { c1: { token: 'legacy-token' } },
      }),
    );
    fs.chmodSync(file, 0o600);
    // pre-split config loads fine (config wins, secrets file empty)
    expect(loadConfig(file, runtime).upstreams.go?.api_key).toBe('legacy-k');
    expect(loadConfig(file, runtime).clients.c1?.token).toBe('legacy-token');
    // any write migrates both to the secrets file
    createConfigStore(file, runtime).update(() => {});
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(raw.upstreams.go.api_key).toBeUndefined();
    expect(raw.clients.c1.token).toBeUndefined();
    expect(loadConfig(file, runtime).upstreams.go?.api_key).toBe('legacy-k');
    expect(loadConfig(file, runtime).clients.c1?.token).toBe('legacy-token');
  });

  test('a corrupt secrets file reads as empty', () => {
    const dir = tempDir();
    const file = path.join(dir, 'secrets.json');
    fs.writeFileSync(file, '{nope');
    expect(readSecrets(runtime, file)).toEqual({});
  });
});
