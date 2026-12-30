import { type RuntimeAdapters, usageDir } from '@ocproxy/core';
import { mediaRoot, sweepOrphanMedia } from '@ocproxy/proxy';
import type { CliContext } from '../types';

export interface StorageStatus {
  config: number;
  usage: number;
  inspector: number;
  media: number;
  logs: number;
  audit: number;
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
  return {
    config,
    usage,
    inspector,
    media,
    logs,
    audit,
    total: config + usage + inspector + media + logs + audit,
  };
}

export function sweepStorageOrphans(ctx: CliContext): string[] {
  return sweepOrphanMedia(ctx.runtime);
}
