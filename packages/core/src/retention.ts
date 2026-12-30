import type { RuntimeAdapters } from './runtime/contracts';

/** Shared retention vocabulary. `14d` exists because the log default is two weeks. */
export const RETENTION_PRESETS = ['never', '7d', '14d', '30d', '90d', '6mo'] as const;
export type RetentionPreset = (typeof RETENTION_PRESETS)[number];

export interface RetentionPolicy {
  usage: RetentionPreset;
  logs: RetentionPreset;
  audit: RetentionPreset;
  inspector: RetentionPreset;
}

export const DEFAULT_RETENTION: RetentionPolicy = {
  usage: '30d',
  logs: '14d',
  audit: '30d',
  inspector: '7d',
};

const DAY_MS = 86_400_000;

export function parseRetention(value: unknown): RetentionPreset {
  if (typeof value === 'string' && (RETENTION_PRESETS as readonly string[]).includes(value)) {
    return value as RetentionPreset;
  }
  throw new Error(`retention must be one of: ${RETENTION_PRESETS.join(', ')}`);
}

/** Milliseconds to keep, or null when the preset is `never`. */
export function retentionMs(preset: RetentionPreset): number | null {
  switch (preset) {
    case 'never':
      return null;
    case '7d':
      return 7 * DAY_MS;
    case '14d':
      return 14 * DAY_MS;
    case '30d':
      return 30 * DAY_MS;
    case '90d':
      return 90 * DAY_MS;
    case '6mo':
      return 180 * DAY_MS;
    default: {
      const exhaustive: never = preset;
      throw new Error(`retention must be one of: ${RETENTION_PRESETS.join(', ')} (${String(exhaustive)})`);
    }
  }
}

export function resolveRetention(raw: Partial<Record<keyof RetentionPolicy, unknown>> | undefined): RetentionPolicy {
  return {
    usage: raw?.usage === undefined ? DEFAULT_RETENTION.usage : parseRetention(raw.usage),
    logs: raw?.logs === undefined ? DEFAULT_RETENTION.logs : parseRetention(raw.logs),
    audit: raw?.audit === undefined ? DEFAULT_RETENTION.audit : parseRetention(raw.audit),
    inspector: raw?.inspector === undefined ? DEFAULT_RETENTION.inspector : parseRetention(raw.inspector),
  };
}

function cutoffDay(now: number, maxAgeMs: number): string {
  return new Date(now - maxAgeMs).toISOString().slice(0, 10);
}

/** Delete usage day files whose date is older than the window. `never` (`maxAgeMs` null) keeps every file. */
export function pruneUsageOlderThan(
  runtime: RuntimeAdapters,
  dir: string,
  maxAgeMs: number | null,
  now = runtime.system.now(),
): string[] {
  if (maxAgeMs === null) return [];
  if (runtime.fs.statKind(dir) !== 'directory') return [];
  const cutoff = cutoffDay(now, maxAgeMs);
  const removed: string[] = [];
  for (const entry of runtime.fs.listDir(dir)) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.jsonl')) continue;
    const day = entry.name.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day >= cutoff) continue;
    runtime.fs.deleteFile(runtime.path.join(dir, entry.name));
    removed.push(day);
  }
  return removed.sort();
}

function lineTime(line: string): number | null {
  try {
    const row = JSON.parse(line) as { ts?: unknown; timestamp?: unknown };
    const raw = row.ts ?? row.timestamp;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string') {
      const parsed = Date.parse(raw);
      return Number.isFinite(parsed) ? parsed : null;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Drop JSONL lines older than the window. Lines with no timestamp stay.
 * Returns how many lines were removed. A missing file is a no-op.
 */
export function pruneJsonlOlderThan(
  runtime: RuntimeAdapters,
  file: string,
  maxAgeMs: number | null,
  now = runtime.system.now(),
): number {
  if (maxAgeMs === null || runtime.fs.statKind(file) !== 'file') return 0;
  const cutoff = now - maxAgeMs;
  const lines = runtime.fs.readText(file).split('\n');
  const kept: string[] = [];
  let removed = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const ts = lineTime(line);
    if (ts !== null && ts < cutoff) {
      removed++;
      continue;
    }
    kept.push(line);
  }
  if (removed === 0) return 0;
  runtime.fs.writeText(file, kept.length ? `${kept.join('\n')}\n` : '');
  return removed;
}

/** Prune a JSONL file and its size-rotated copies (`file.1` …). */
export function pruneJsonlTree(
  runtime: RuntimeAdapters,
  file: string,
  maxAgeMs: number | null,
  now = runtime.system.now(),
): number {
  let removed = pruneJsonlOlderThan(runtime, file, maxAgeMs, now);
  for (let i = 1; i <= 8; i++) removed += pruneJsonlOlderThan(runtime, `${file}.${i}`, maxAgeMs, now);
  return removed;
}

/**
 * Delete rotated text logs older than the window. The active file stays,
 * because a running service may still hold it open.
 */
export function pruneRotatedLogsOlderThan(
  runtime: RuntimeAdapters,
  file: string,
  maxAgeMs: number | null,
  now = runtime.system.now(),
): string[] {
  if (maxAgeMs === null) return [];
  const cutoff = now - maxAgeMs;
  const removed: string[] = [];
  for (let i = 1; i <= 8; i++) {
    const rotated = `${file}.${i}`;
    if (runtime.fs.statKind(rotated) !== 'file') continue;
    if (runtime.fs.fileMtimeMs(rotated) >= cutoff) continue;
    runtime.fs.deleteFile(rotated);
    removed.push(runtime.path.basename(rotated));
  }
  return removed;
}
