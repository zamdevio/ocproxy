import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  UPSTREAM_TYPES,
  UpstreamError,
  type UpstreamFlags,
  createConfigStore,
  createUpstreamAccessor,
  readAuditEntries,
  resolvePathSet,
} from './index';
import { createBunRuntimeAdapters } from './runtime/bun';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];
const outerHome = process.env.OCPROXY_HOME;

function setup(): { store: ReturnType<typeof createConfigStore>; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-acc-'));
  dirs.push(dir);
  // Audit lines go under OCPROXY_HOME; give each test its own log.
  process.env.OCPROXY_HOME = dir;
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify({}));
  fs.chmodSync(file, 0o600);
  return { store: createConfigStore(file, runtime), file };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

const FLAGS: UpstreamFlags = { type: 'openai-compatible', baseUrl: 'https://api.example.com/v1/' };

describe('upstream accessor', () => {
  test('normalizes base URLs (trailing slash stripped, protocol required)', () => {
    const { store } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    expect(accessor.normalizeBaseUrl('https://x.example/v1/')).toBe('https://x.example/v1');
    expect(accessor.normalizeBaseUrl(undefined)).toBeNull();
    expect(() => accessor.normalizeBaseUrl('ftp://x.example')).toThrow(UpstreamError);
  });

  test('types come from the schema; unknown types are refused before writing', () => {
    const { store, file } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    expect(UPSTREAM_TYPES).toContain('openai-compatible');
    expect(UPSTREAM_TYPES).not.toContain('gemini');
    const before = fs.readFileSync(file, 'utf8');
    for (const type of ['gemini', 'ollama']) {
      expect(() => accessor.create('x', { ...FLAGS, type } as unknown as UpstreamFlags)).toThrow(/type must be one of/);
    }
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  test('create refuses duplicate names but allows a shared base URL', () => {
    const { store } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    accessor.create('a', FLAGS);
    expect(() => accessor.create('a', FLAGS)).toThrow(UpstreamError);
    accessor.create('b', { ...FLAGS, contextWindow: 16_000 });
    expect(accessor.get('b')?.baseUrl).toBe(accessor.get('a')?.baseUrl);
    expect(store.read().upstreams.b?.context_window).toBe(16_000);
    accessor.update('b', { baseUrl: 'https://api.example.com/v1/' });
    expect(accessor.get('b')?.baseUrl).toBe('https://api.example.com/v1');
  });

  test('built-in rules: cannot create over, cannot remove, never a default', () => {
    const { store } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    expect(() => accessor.create('opencode-free', FLAGS)).toThrow(/built in/);
    expect(() => accessor.remove('opencode-free')).toThrow(/cannot be removed/);
    expect(() => accessor.setDefault('opencode-free')).toThrow(/never a default/);
    // non-built-in default works and remove clears it
    accessor.create('paid', FLAGS);
    accessor.setDefault('paid');
    expect(store.read().defaults?.upstream).toBe('paid');
    accessor.remove('paid');
    expect(store.read().defaults?.upstream).toBeUndefined();
    expect(store.read().upstreams.paid).toBeUndefined();
  });

  test('built-in update writes only the user delta and enable/disable round-trips', () => {
    const { store, file } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    const raw = () => JSON.parse(fs.readFileSync(file, 'utf8')).upstreams;
    accessor.update('opencode-free', { apiKey: 'sk-user', contextWindow: 64_000 });
    // the credential lives in the 0600 secrets file, not in config.json
    expect(raw()['opencode-free']).toEqual({ type: 'opencode-free', context_window: 64_000 });
    const secretsFile = path.join(path.dirname(file), 'secrets.json');
    expect(JSON.parse(fs.readFileSync(secretsFile, 'utf8')).upstreams['opencode-free']).toEqual({ api_key: 'sk-user' });
    // and the effective view still carries it
    expect(accessor.get('opencode-free')?.cfg.api_key).toBe('sk-user');
    accessor.setEnabled('opencode-free', true);
    expect(raw()['opencode-free']?.enabled).toBe(true);
    accessor.setEnabled('opencode-free', false);
    // back at the compiled default (disabled) -> the enable delta collapses away
    expect(raw()['opencode-free']?.enabled).toBeUndefined();
  });

  test('type changes are refused and unknown upstreams fail', () => {
    const { store } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    expect(() => accessor.update('opencode-free', { type: 'openai' })).toThrow(/type cannot change/);
    expect(() => accessor.remove('ghost')).toThrow(/not found/);
    expect(() => accessor.setEnabled('ghost', true)).toThrow(/not found/);
  });

  test('list views expose typed fields and the built-in marker', () => {
    const { store } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    accessor.create('paid', FLAGS);
    const views = accessor.list();
    const paid = views.find((v) => v.name === 'paid');
    expect(paid?.builtin).toBe(false);
    expect(paid?.enabled).toBe(true);
    expect(paid?.requiresCredential).toBe(true);
    expect(paid?.baseUrl).toBe('https://api.example.com/v1');
    const free = views.find((v) => v.name === 'opencode-free');
    expect(free?.builtin).toBe(true);
    expect(free?.enabled).toBe(false);
    expect(free?.requiresCredential).toBe(false);
  });

  test('health results are cached per upstream within the TTL', async () => {
    const { store } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    accessor.create('paid', FLAGS);
    let calls = 0;
    const probe = () => {
      calls++;
      return Promise.resolve({ ok: true, status: 200, ms: 5 });
    };
    const first = await accessor.health('paid', probe);
    expect(first.ok).toBe(true);
    const second = await accessor.health('paid', probe);
    expect(calls).toBe(1);
    expect(second.checkedAt).toBe(first.checkedAt);
    expect(accessor.cachedHealth('paid')?.status).toBe(200);
  });

  test('null clears fields; secrets leave secrets.json; audit never carries them', () => {
    const { store, file } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    accessor.create('paid', {
      ...FLAGS,
      apiKey: 'sk-secret-1',
      requestsPerMinute: 30,
      concurrency: 2,
      contextWindow: 100_000,
      headers: { 'X-Org': 'acme', Authorization: 'Bearer abc' },
    });
    // a masked header value round-trips to the stored one
    accessor.update('paid', { headers: { 'X-Org': 'acme2', Authorization: '***' }, apiKey: 'sk-secret-2' });
    expect(accessor.get('paid')?.cfg.headers).toEqual({ 'X-Org': 'acme2', Authorization: 'Bearer abc' });
    expect(accessor.get('paid')?.cfg.api_key).toBe('sk-secret-2');
    accessor.update('paid', {
      apiKey: null,
      requestsPerMinute: null,
      concurrency: null,
      contextWindow: null,
      headers: null,
    });
    const cfg = accessor.get('paid')?.cfg;
    expect(cfg?.api_key).toBeUndefined();
    expect(cfg?.rate_limit).toBeUndefined();
    expect(cfg?.concurrency).toBeUndefined();
    expect(cfg?.context_window).toBeUndefined();
    expect(cfg?.headers).toBeUndefined();
    const secretsFile = path.join(path.dirname(file), 'secrets.json');
    const secrets = fs.existsSync(secretsFile) ? fs.readFileSync(secretsFile, 'utf8') : '';
    expect(secrets).not.toContain('sk-secret');
    const audit = readAuditEntries(runtime, resolvePathSet(runtime))
      .map((row) => row.detail ?? '')
      .join('\n');
    expect(audit).not.toContain('sk-secret');
    expect(audit).not.toContain('Bearer abc');
    expect(audit).toContain('api_key=replaced');
    expect(audit).toContain('api_key=cleared context_window=none rpm=none concurrency=none headers=none');
  });

  test('bad numbers, headers, and empty updates are refused before writing', () => {
    const { store, file } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    accessor.create('paid', FLAGS);
    const before = fs.readFileSync(file, 'utf8');
    expect(() => accessor.update('paid', { requestsPerMinute: 0 })).toThrow(/whole number/);
    expect(() => accessor.update('paid', { contextWindow: 1.5 })).toThrow(/whole number/);
    expect(() => accessor.update('paid', { concurrency: Number.NaN })).toThrow(/whole number/);
    expect(() => accessor.update('paid', { headers: { 'bad name': 'x' } })).toThrow(/invalid header/);
    expect(() => accessor.update('paid', { headers: { 'X-A': 'a\r\nb' } })).toThrow(/line break/);
    expect(() => accessor.update('paid', { baseUrl: null })).toThrow(/need a base URL/);
    expect(() => accessor.update('paid', {})).toThrow(/nothing to update/);
    expect(() => accessor.create('two words', FLAGS)).toThrow(/spaces/);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  test('format updates keep stored verdicts; only recordFormatProbe writes passed', () => {
    const { store } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    accessor.create('paid', { ...FLAGS, formats: [{ type: 'openai', probe: 'untested' }] });
    accessor.recordFormatProbe('paid', 'openai', 'passed');
    accessor.update('paid', {
      formats: [
        { type: 'openai', probe: 'passed' },
        { type: 'anthropic', probe: 'passed' },
      ],
    });
    expect(accessor.get('paid')?.cfg.formats).toEqual([
      { type: 'openai', probe: 'passed' },
      { type: 'anthropic', probe: 'untested' },
    ]);
  });

  test('clearDefault drops the default and reports it', () => {
    const { store } = setup();
    const accessor = createUpstreamAccessor(store, runtime);
    expect(accessor.clearDefault()).toBeNull();
    accessor.create('paid', FLAGS);
    accessor.setDefault('paid');
    expect(accessor.clearDefault()).toBe('paid');
    expect(store.read().defaults?.upstream).toBeUndefined();
  });
});
