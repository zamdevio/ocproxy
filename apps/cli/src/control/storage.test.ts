import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import type { CliContext } from '../types';
import {
  applyStorageRetention,
  clearStorage,
  storageStatus,
  sweepStorageOrphans,
  sweepStorageOrphansPreview,
} from './storage';

const dirs: string[] = [];
const runtime = createBunRuntimeAdapters();
const outerHome = process.env.OCPROXY_HOME;

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

function home(): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-storage-'));
  dirs.push(root);
  process.env.OCPROXY_HOME = root;
  const paths: PathSet = {
    config: root,
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'logs'),
    runtime: path.join(root, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(paths.config, 'config.json'), '{"port":7410}\n', { mode: 0o600 });
  fs.writeFileSync(path.join(paths.config, 'secrets.json'), '{"k":"v"}\n', { mode: 0o600 });
  fs.mkdirSync(path.join(paths.state, 'usage'), { recursive: true });
  fs.writeFileSync(path.join(paths.state, 'usage', '2026-12-30.jsonl'), 'usage\n');
  fs.writeFileSync(path.join(paths.state, 'audit.jsonl'), 'audit\n');
  fs.writeFileSync(path.join(paths.logs, 'proxy.log'), 'log\n');
  fs.writeFileSync(path.join(paths.data, 'inspector.jsonl'), '{"id":"live"}\n');
  fs.mkdirSync(path.join(paths.data, 'inspector-media', 'live'), { recursive: true });
  fs.writeFileSync(path.join(paths.data, 'inspector-media', 'live', 'a.bin'), 'media');
  fs.mkdirSync(path.join(paths.data, 'inspector-media', 'orphan'), { recursive: true });
  return {
    runtime,
    paths,
    configFile: path.join(paths.config, 'config.json'),
    flags: {},
    opts: { quiet: true },
  };
}

test('storage status reports byte counts for each store', () => {
  const ctx = home();
  const status = storageStatus(ctx);
  expect(status.config).toBeGreaterThan(0);
  expect(status.usage).toBe(6);
  expect(status.inspector).toBeGreaterThan(0);
  expect(status.media).toBe(5);
  expect(status.logs).toBe(4);
  expect(status.audit).toBe(6);
  expect(status.database).toBeGreaterThanOrEqual(0);
  expect(status.total).toBe(
    status.config + status.usage + status.inspector + status.media + status.logs + status.audit + status.database,
  );
});

test('storage sweep removes orphan media folders', () => {
  const ctx = home();
  fs.writeFileSync(path.join(ctx.paths.data, 'inspector-media', 'orphan', 'b.bin'), 'orphan-bytes');
  const preview = sweepStorageOrphansPreview(ctx);
  expect(preview.count).toBe(1);
  expect(preview.bytes).toBeGreaterThan(0);
  const removed = sweepStorageOrphans(ctx);
  expect(removed).toEqual(['orphan']);
  expect(fs.existsSync(path.join(ctx.paths.data, 'inspector-media', 'orphan'))).toBe(false);
  expect(fs.existsSync(path.join(ctx.paths.data, 'inspector-media', 'live'))).toBe(true);
  expect(sweepStorageOrphansPreview(ctx)).toEqual({ count: 0, bytes: 0 });
});

test('retention never keeps old usage files, and 30d drops them', () => {
  const ctx = home();
  const old = path.join(ctx.paths.state, 'usage', '2020-01-01.jsonl');
  fs.writeFileSync(old, '{"ts":1}\n');
  fs.writeFileSync(ctx.configFile, JSON.stringify({ port: 7410, storage: { retention: { usage: 'never' } } }));
  fs.chmodSync(ctx.configFile, 0o600);
  applyStorageRetention(ctx);
  expect(fs.existsSync(old)).toBe(true);
  fs.writeFileSync(ctx.configFile, JSON.stringify({ port: 7410, storage: { retention: { usage: '30d' } } }));
  fs.chmodSync(ctx.configFile, 0o600);
  applyStorageRetention(ctx);
  expect(fs.existsSync(old)).toBe(false);
  expect(fs.existsSync(path.join(ctx.paths.state, 'usage', '2026-12-30.jsonl'))).toBe(true);
});

test('clear older-than removes only the requested window', () => {
  const ctx = home();
  const old = path.join(ctx.paths.state, 'usage', '2020-01-01.jsonl');
  fs.writeFileSync(old, '{"ts":1}\n');
  const result = clearStorage(ctx, { store: 'usage', olderThan: '7d' });
  expect(result.removed).toBe(1);
  expect(fs.existsSync(old)).toBe(false);
  expect(fs.existsSync(path.join(ctx.paths.state, 'usage', '2026-12-30.jsonl'))).toBe(true);
});
