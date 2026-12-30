import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBunRuntimeAdapters } from '../runtime/exports/bun';
import { createConfigStore } from './store';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

function tempConfig(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-test-'));
  dirs.push(dir);
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(
    file,
    JSON.stringify({
      clients: { cursor: { token: 'secret', upstream: 'go' } },
      upstreams: { go: { type: 'opencode-go', api_key: 'k' } },
    }),
  );
  fs.chmodSync(file, 0o600);
  return file;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

test('gets, sets and unsets dotted keys', () => {
  const store = createConfigStore(tempConfig(), runtime);
  expect(store.get('clients.cursor.token')).toBe('secret');
  store.set('clients.cursor.rate_limit.requests_per_minute', 30);
  expect(store.get('clients.cursor.rate_limit.requests_per_minute')).toBe(30);
  store.unset('clients.cursor.rate_limit.requests_per_minute');
  expect(store.get('clients.cursor.rate_limit.requests_per_minute')).toBeUndefined();
});

test('unsets array keys and addresses names that contain dots', () => {
  const file = tempConfig();
  const store = createConfigStore(file, runtime);
  store.set('cors_origins', ['https://a.example', 'https://b.example']);
  store.unset('cors_origins.0');
  expect(store.get('cors_origins')).toEqual(['https://b.example']);
  store.update((cfg) => {
    cfg.clients['my.token'] = { protocol: 'openai', token_hash: 'dotted', scopes: ['proxy'] };
  });
  expect(store.get('clients.my.token.token_hash')).toBe('dotted');
});

test('writes atomically with 0600 permissions', () => {
  const file = tempConfig();
  const store = createConfigStore(file, runtime);
  store.set('clients.cursor.max_body_bytes', 1024);
  if (process.platform !== 'win32') {
    const mode = fs.statSync(file).mode & 0o777;
    expect(mode).toBe(0o600);
  }
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).clients.cursor.max_body_bytes).toBe(1024);
});

test('refuses a live lock and recovers a stale one', () => {
  const file = tempConfig();
  const store = createConfigStore(file, runtime);
  fs.writeFileSync(`${file}.lock`, String(process.pid));
  expect(() => store.set('clients.cursor.token', 'x')).toThrow('locked');
  fs.writeFileSync(`${file}.lock`, '999999');
  store.set('clients.cursor.token', 'y');
  expect(store.get('clients.cursor.token')).toBe('y');
});
