import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BUILTIN_NAMES,
  builtinDefaults,
  createConfigStore,
  isBuiltinUpstream,
  loadConfig,
  mergeBuiltinUpstreams,
  stripBuiltinDefaultFields,
  stripDefaultedBuiltins,
} from './index';
import { createBunRuntimeAdapters } from './runtime/bun';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

function tempConfig(upstreams: Record<string, unknown> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-builtin-'));
  dirs.push(dir);
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ upstreams }));
  fs.chmodSync(file, 0o600);
  return file;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

test('opencode-free is always present in the merged registry', () => {
  expect(BUILTIN_NAMES).toContain('opencode-free');
  expect(isBuiltinUpstream('opencode-free')).toBe(true);
  const cfg = loadConfig(tempConfig(), runtime);
  expect(cfg.upstreams['opencode-free']).toBeDefined();
  expect(cfg.upstreams['opencode-free']?.type).toBe('opencode-free');
  // second-class: present but disabled until the user opts in
  expect(cfg.upstreams['opencode-free']?.enabled).toBe(false);
});

test('user fields override compiled defaults field by field', () => {
  const merged = mergeBuiltinUpstreams({
    'opencode-free': { type: 'opencode-free', api_key: 'sk-user', context_window: 64_000 },
  });
  const free = merged['opencode-free'] as Record<string, unknown>;
  expect(free.base_url).toBe(builtinDefaults('opencode-free')?.base_url); // default kept
  expect(free.api_key).toBe('sk-user'); // user override
  expect(free.context_window).toBe(64_000); // user override
  expect(free.enabled).toBe(false); // default kept
});

test('loadConfig applies overrides from disk', () => {
  const file = tempConfig({
    'opencode-free': { type: 'opencode-free', base_url: 'https://mirror.example/v1', enabled: true },
  });
  const cfg = loadConfig(file, runtime);
  expect(cfg.upstreams['opencode-free']?.base_url).toBe('https://mirror.example/v1');
  expect(cfg.upstreams['opencode-free']?.enabled).toBe(true);
  // and the untouched default is still merged in
  expect(cfg.upstreams['opencode-free']?.context_window).toBe(builtinDefaults('opencode-free')?.context_window);
});

test('writes persist only user deltas, never compiled defaults', () => {
  const file = tempConfig({ other: { type: 'openai-compatible', base_url: 'https://x.example' } });
  const store = createConfigStore(file, runtime);
  store.update((draft) => {
    // enabling matches the compiled default? no: default is disabled, so this is a real override
    const free = draft.upstreams['opencode-free'];
    if (free) free.enabled = true;
  });
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(raw.upstreams['opencode-free']).toEqual({ type: 'opencode-free', enabled: true });
  expect(raw.upstreams.other).toBeDefined();
  // the effective view still has the full defaults
  expect(loadConfig(file, runtime).upstreams['opencode-free']?.base_url).toBeDefined();
});

test('an override equal to the defaults collapses back to nothing', () => {
  const file = tempConfig();
  const store = createConfigStore(file, runtime);
  store.update((draft) => {
    const free = draft.upstreams['opencode-free'];
    if (free) free.enabled = true; // first an override...
  });
  store.update((draft) => {
    const free = draft.upstreams['opencode-free'];
    if (free) free.enabled = false; // ...then back to the compiled default
  });
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(raw.upstreams['opencode-free']).toBeUndefined();
  expect(loadConfig(file, runtime).upstreams['opencode-free']?.enabled).toBe(false);
});

test('strip helpers', () => {
  const defaults = builtinDefaults('opencode-free') as Record<string, unknown>;
  const delta = stripBuiltinDefaultFields('opencode-free', {
    type: 'opencode-free',
    base_url: defaults.base_url as string,
    api_key: 'sk-user',
  });
  expect(delta).toEqual({ type: 'opencode-free', api_key: 'sk-user' });
  expect(stripDefaultedBuiltins({ 'opencode-free': { type: 'opencode-free' } })).toEqual({});
  expect(Object.keys(stripDefaultedBuiltins({ 'opencode-free': { type: 'opencode-free', enabled: true } }))).toEqual([
    'opencode-free',
  ]);
});
