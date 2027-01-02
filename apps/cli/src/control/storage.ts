import {
  type RetentionPolicy,
  type RetentionPreset,
  type RuntimeAdapters,
  clearAuditRows,
  clearUsageRows,
  loadConfig,
  parseRetention,
  pruneAuditRows,
  pruneJsonlTree,
  pruneRotatedLogsOlderThan,
  pruneUsageOlderThan,
  pruneUsageRows,
  resolveRetention,
  retentionMs,
  stateDbFile,
  usageDir,
} from '@ocproxy/core';
import { listOrphanMedia, mediaRoot, pruneInspectorOlderThan, sweepOrphanMedia } from '@ocproxy/proxy';
import { ControlError } from '../control';
import { clearTraces } from '../inspector/replay';
import type { CliContext } from '../types';

export interface StorageStatus {
  config: number;
  usage: number;
  inspector: number;
  media: number;
  logs: number;
  audit: number;
  database: number;
  total: number;
}

function fileBytes(runtime: RuntimeAdapters, filePath: string): number {
  return runtime.fs.statKind(filePath) === 'file' ? runtime.fs.fileSize(filePath) : 0;
}

function treeBytes(runtime: RuntimeAdapters, dirPath: string): number {
  if (runtime.fs.statKind(dirPath) === 'file') return runtime.fs.fileSize(dirPath);
  if (runtime.fs.statKind(dirPath) !== 'directory') return 0;
  let total = 0;
  for (const entry of runtime.fs.listDir(dirPath)) {
    const child = runtime.path.join(dirPath, entry.name);
    if (entry.kind === 'directory') total += treeBytes(runtime, child);
    else if (entry.kind === 'file') total += runtime.fs.fileSize(child);
  }
  return total;
}

export function storageStatus(ctx: CliContext): StorageStatus {
  const { runtime, paths } = ctx;
  const config =
    fileBytes(runtime, ctx.configFile) + fileBytes(runtime, runtime.path.join(paths.config, 'secrets.json'));
  const usage = treeBytes(runtime, usageDir(runtime, paths));
  const inspector = fileBytes(runtime, runtime.path.join(paths.data, 'inspector.jsonl'));
  const media = treeBytes(runtime, mediaRoot(runtime));
  const logs = treeBytes(runtime, paths.logs);
  const audit = fileBytes(runtime, runtime.path.join(paths.state, 'audit.jsonl'));
  const database = fileBytes(runtime, stateDbFile(runtime, paths));
  return {
    config,
    usage,
    inspector,
    media,
    logs,
    audit,
    database,
    total: config + usage + inspector + media + logs + audit + database,
  };
}

export interface OrphanMediaPreview {
  count: number;
  bytes: number;
}

export function sweepStorageOrphansPreview(ctx: CliContext): OrphanMediaPreview {
  const root = mediaRoot(ctx.runtime, ctx.paths);
  const names = listOrphanMedia(ctx.runtime, ctx.paths);
  let bytes = 0;
  for (const name of names) bytes += treeBytes(ctx.runtime, ctx.runtime.path.join(root, name));
  return { count: names.length, bytes };
}

export function sweepStorageOrphans(ctx: CliContext): string[] {
  return sweepOrphanMedia(ctx.runtime, ctx.paths);
}

export function storageRetention(ctx: CliContext): RetentionPolicy {
  return resolveRetention(loadConfig(ctx.configFile, ctx.runtime).storage?.retention);
}

const STORES = ['usage', 'logs', 'audit', 'inspector'] as const;
export type StorageStore = (typeof STORES)[number];

function parseStore(value: unknown): StorageStore | 'all' {
  if (value === 'all' || (typeof value === 'string' && (STORES as readonly string[]).includes(value))) {
    return value as StorageStore | 'all';
  }
  throw new ControlError('store must be usage, logs, audit, inspector, or all');
}

function clearStore(ctx: CliContext, store: StorageStore, maxAgeMs: number | null, all: boolean): number {
  const { runtime, paths } = ctx;
  if (store === 'usage') {
    const dir = usageDir(runtime, paths);
    if (all) {
      let removed = 0;
      if (runtime.fs.statKind(dir) === 'directory') {
        for (const entry of runtime.fs.listDir(dir)) {
          if (entry.kind !== 'file' || !entry.name.endsWith('.jsonl')) continue;
          runtime.fs.deleteFile(runtime.path.join(dir, entry.name));
          removed++;
        }
      }
      clearUsageRows(runtime, paths);
      return removed;
    }
    const removed = pruneUsageOlderThan(runtime, dir, maxAgeMs).length;
    pruneUsageRows(runtime, paths, maxAgeMs);
    return removed;
  }
  if (store === 'audit') {
    const file = runtime.path.join(paths.state, 'audit.jsonl');
    if (all) {
      for (const target of [file, ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${file}.${n}`)]) {
        if (runtime.fs.statKind(target) === 'file') runtime.fs.writeText(target, '');
      }
      clearAuditRows(runtime, paths);
      return 1;
    }
    const removed = pruneJsonlTree(runtime, file, maxAgeMs);
    pruneAuditRows(runtime, paths, maxAgeMs);
    return removed;
  }
  if (store === 'logs') {
    const jsonl = runtime.path.join(paths.logs, 'proxy.jsonl');
    let removed = 0;
    if (all) {
      for (const target of [jsonl, ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${jsonl}.${n}`)]) {
        if (runtime.fs.statKind(target) === 'file') runtime.fs.writeText(target, '');
      }
    } else {
      removed += pruneJsonlTree(runtime, jsonl, maxAgeMs);
    }
    for (const name of ['proxy.log', 'cloudflared.log']) {
      const file = runtime.path.join(paths.logs, name);
      if (all) {
        for (let i = 1; i <= 8; i++) {
          const rotated = `${file}.${i}`;
          if (runtime.fs.statKind(rotated) === 'file') {
            runtime.fs.deleteFile(rotated);
            removed++;
          }
        }
      } else {
        removed += pruneRotatedLogsOlderThan(runtime, file, maxAgeMs).length;
      }
    }
    return removed;
  }
  if (all) return clearTraces(ctx);
  return pruneInspectorOlderThan(runtime, maxAgeMs, paths);
}

/** Apply the configured retention windows. `never` leaves that store alone. */
export function applyStorageRetention(ctx: CliContext): { store: StorageStore; removed: number }[] {
  const policy = storageRetention(ctx);
  return STORES.map((store) => ({
    store,
    removed: clearStore(ctx, store, retentionMs(policy[store]), false),
  }));
}

export function clearStorage(
  ctx: CliContext,
  input: { store: unknown; olderThan?: unknown; all?: boolean },
): { store: StorageStore | 'all'; removed: number } {
  const store = parseStore(input.store);
  const all = input.all === true;
  if (!all && input.olderThan === undefined) {
    throw new ControlError('clear needs --older-than or --all');
  }
  let maxAgeMs: number | null = null;
  if (!all) {
    let preset: RetentionPreset;
    try {
      preset = parseRetention(input.olderThan);
    } catch (e) {
      throw new ControlError(String((e as Error).message));
    }
    if (preset === 'never') throw new ControlError('older-than cannot be never');
    maxAgeMs = retentionMs(preset);
  }
  if (store === 'all') {
    const removed = STORES.reduce((sum, name) => sum + clearStore(ctx, name, maxAgeMs, all), 0);
    return { store, removed };
  }
  return { store, removed: clearStore(ctx, store, maxAgeMs, all) };
}
