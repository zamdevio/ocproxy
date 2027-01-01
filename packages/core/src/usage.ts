import type { Database } from 'bun:sqlite';
import { loadConfig } from './config';
import { dayInZone, zoneDayStartMs } from './day';
import { openStateDb, stateDbFile } from './db';
import { type PathSet, configFile, resolvePathSet } from './paths';
import { DEFAULT_RETENTION, pruneUsageOlderThan, resolveRetention, retentionMs } from './retention';
import type { RuntimeAdapters } from './runtime/contracts';

export interface UsageEvent {
  ts: number;
  client?: string;
  upstream?: string;
  model?: string;
  status: number;
  ms?: number;
  bytesIn?: number;
  bytesOut?: number;
  /** Why a request failed when the status alone is misleading (e.g. `free-gate-tools`). */
  reason?: string;
}

export interface UsageTotals {
  requests: number;
  errors: number;
  /** Free-lane gate rejections (counted in errors, not real rate limits). */
  rejected: number;
  ms: number;
  bytesIn: number;
  bytesOut: number;
  byStatus: Record<string, number>;
}

export function emptyTotals(): UsageTotals {
  return { requests: 0, errors: 0, rejected: 0, ms: 0, bytesIn: 0, bytesOut: 0, byStatus: {} };
}

function add(target: UsageTotals, event: UsageEvent): void {
  target.requests++;
  if (event.status >= 400) target.errors++;
  if (event.reason === 'free-gate-tools') target.rejected++;
  target.ms += event.ms ?? 0;
  target.bytesIn += event.bytesIn ?? 0;
  target.bytesOut += event.bytesOut ?? 0;
  const key = String(event.status);
  target.byStatus[key] = (target.byStatus[key] ?? 0) + 1;
}

export function usageDir(runtime: RuntimeAdapters, paths: PathSet): string {
  return runtime.path.join(paths.state, 'usage');
}

/** IANA zone the dashboard buckets days in: `ui.timezone`, else the host zone. */
function configuredZone(runtime: RuntimeAdapters, paths: PathSet): string {
  try {
    const ui = loadConfig(configFile(runtime, paths), runtime).ui;
    const zone = ui?.timezone;
    if (zone && zone.length > 0) return zone;
  } catch {
    /* fall through to the host zone */
  }
  return resolvedHostZone();
}

function resolvedHostZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

const IMPORT_KEY = 'usage_jsonl_imported';

function withStateDb<T>(runtime: RuntimeAdapters, paths: PathSet, fn: (db: Database) => T): T {
  runtime.fs.mkdirp(paths.state);
  const db = openStateDb(stateDbFile(runtime, paths));
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function insertUsageEvent(db: Database, event: UsageEvent): void {
  db.query(
    `INSERT INTO requests (ts, client, upstream, model, status, ms, bytes_in, bytes_out, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    event.ts,
    event.client ?? null,
    event.upstream ?? null,
    event.model ?? null,
    event.status,
    event.ms ?? null,
    event.bytesIn ?? null,
    event.bytesOut ?? null,
    event.reason ?? null,
  );
}

function usageImported(db: Database): boolean {
  const row = db.query('SELECT value FROM meta WHERE key = ?').get(IMPORT_KEY) as { value: string } | null;
  return row?.value === '1';
}

/** Copy retained JSONL day files into `requests` once. Later reads use the table. */
function importUsageJsonl(runtime: RuntimeAdapters, paths: PathSet, db: Database): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (usageImported(db)) {
      db.exec('COMMIT');
      return;
    }
    const dir = usageDir(runtime, paths);
    if (runtime.fs.statKind(dir) === 'directory') {
      for (const entry of runtime.fs.listDir(dir)) {
        if (entry.kind !== 'file' || !entry.name.endsWith('.jsonl')) continue;
        const lines = runtime.fs.readText(runtime.path.join(dir, entry.name)).split('\n');
        for (const line of lines) {
          if (!line.trim()) continue;
          let event: UsageEvent;
          try {
            event = JSON.parse(line) as UsageEvent;
          } catch {
            continue;
          }
          if (!Number.isFinite(event.ts) || !Number.isFinite(event.status)) continue;
          insertUsageEvent(db, event);
        }
      }
    }
    db.query('INSERT INTO meta (key, value) VALUES (?, ?)').run(IMPORT_KEY, '1');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function rowToEvent(row: {
  ts: number;
  client: string | null;
  upstream: string | null;
  model: string | null;
  status: number;
  ms: number | null;
  bytes_in: number | null;
  bytes_out: number | null;
  reason: string | null;
}): UsageEvent {
  return {
    ts: row.ts,
    client: row.client ?? undefined,
    upstream: row.upstream ?? undefined,
    model: row.model ?? undefined,
    status: row.status,
    ms: row.ms ?? undefined,
    bytesIn: row.bytes_in ?? undefined,
    bytesOut: row.bytes_out ?? undefined,
    reason: row.reason ?? undefined,
  };
}

export interface UsageDay {
  day: string;
  requests: number;
  errors: number;
  ms: number;
}

export interface UsageSummary {
  totals: UsageTotals & { deltaRequests?: number };
  byClient: Record<string, UsageTotals>;
  byUpstream: Record<string, UsageTotals>;
  days: string[];
  series: UsageDay[];
  /** IANA zone the `day` buckets were computed in ('' = server-local). */
  bucket_zone?: string;
}

function summarize(events: { day: string; event: UsageEvent }[], bucketZone?: string): UsageSummary {
  const summary: UsageSummary = { totals: emptyTotals(), byClient: {}, byUpstream: {}, days: [], series: [] };
  const byDay = new Map<string, UsageDay>();
  const usedDays = new Set<string>();
  for (const { day, event } of events) {
    usedDays.add(day);
    add(summary.totals, event);
    const bucket = byDay.get(day) ?? { day, requests: 0, errors: 0, ms: 0 };
    bucket.requests++;
    if (event.status >= 400) bucket.errors++;
    bucket.ms += event.ms ?? 0;
    byDay.set(day, bucket);
    if (event.client) {
      summary.byClient[event.client] ??= emptyTotals();
      add(summary.byClient[event.client] as UsageTotals, event);
    }
    if (event.upstream) {
      summary.byUpstream[event.upstream] ??= emptyTotals();
      add(summary.byUpstream[event.upstream] as UsageTotals, event);
    }
  }
  summary.days = [...usedDays].sort();
  summary.series = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  if (summary.series.length >= 2) {
    const previous = summary.series[summary.series.length - 2]?.requests ?? 0;
    const latest = summary.series[summary.series.length - 1]?.requests ?? 0;
    if (previous > 0) summary.totals.deltaRequests = Math.round(((latest - previous) / previous) * 1000) / 10;
  }
  if (bucketZone) summary.bucket_zone = bucketZone;
  return summary;
}

function readUsageFiles(runtime: RuntimeAdapters, paths: PathSet, cutoff: number, client?: string): UsageSummary {
  const zone = configuredZone(runtime, paths);
  const dir = usageDir(runtime, paths);
  if (runtime.fs.statKind(dir) !== 'directory') return summarize([], zone);
  const events: { day: string; event: UsageEvent }[] = [];
  for (const entry of runtime.fs.listDir(dir)) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.jsonl')) continue;
    const day = entry.name.slice(0, 10);
    const lines = runtime.fs.readText(runtime.path.join(dir, entry.name)).split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      let event: UsageEvent;
      try {
        event = JSON.parse(line) as UsageEvent;
      } catch {
        continue;
      }
      if (event.ts < cutoff) continue;
      if (client && event.client !== client) continue;
      // File names are legacy UTC days; re-derive each event's bucket in the
      // configured zone so the fallback path matches the DB path.
      events.push({ day: dayInZone(event.ts, zone), event });
    }
  }
  return summarize(events, zone);
}

function readUsageRows(runtime: RuntimeAdapters, paths: PathSet, cutoff: number, client?: string): UsageSummary {
  const zone = configuredZone(runtime, paths);
  return withStateDb(runtime, paths, (db) => {
    importUsageJsonl(runtime, paths, db);
    const rows = (
      client
        ? db
            .query(
              `SELECT ts, client, upstream, model, status, ms, bytes_in, bytes_out, reason
               FROM requests WHERE ts >= ? AND client = ? ORDER BY ts`,
            )
            .all(cutoff, client)
        : db
            .query(
              `SELECT ts, client, upstream, model, status, ms, bytes_in, bytes_out, reason
               FROM requests WHERE ts >= ? ORDER BY ts`,
            )
            .all(cutoff)
    ) as Parameters<typeof rowToEvent>[0][];
    return summarize(
      rows.map((row) => ({ day: dayInZone(row.ts, zone), event: rowToEvent(row) })),
      zone,
    );
  });
}

function usageRetentionMs(runtime: RuntimeAdapters, paths: PathSet): number | null {
  let preset = DEFAULT_RETENTION.usage;
  try {
    preset = resolveRetention(loadConfig(configFile(runtime, paths), runtime).storage?.retention).usage;
  } catch {
    /* keep the default window when config cannot be read */
  }
  return retentionMs(preset);
}

/**
 * Drop request rows whose local-configured-zone day is older than the window.
 * `never` keeps every row. Day boundaries are evaluated in the same zone the
 * summary buckets use, so pruning and charting agree near midnight.
 */
export function pruneUsageRows(
  runtime: RuntimeAdapters,
  paths: PathSet,
  maxAgeMs: number | null,
  now = runtime.system.now(),
): number {
  if (maxAgeMs === null) return 0;
  const zone = configuredZone(runtime, paths);
  const cutoff = dayInZone(now - maxAgeMs, zone);
  const cutoffStart = zoneDayStartMs(cutoff, zone);
  return withStateDb(runtime, paths, (db) => {
    importUsageJsonl(runtime, paths, db);
    // Zone-day floors are monotone in ts, so "zone day strictly before the
    // cutoff day" is exactly `ts < zoneDayStartMs(cutoffDay)`.
    const result = db.query('DELETE FROM requests WHERE ts < ?').run(cutoffStart);
    return result.changes;
  });
}

/** Delete every usage row. The JSONL import flag stays set so a later read does not restore them. */
export function clearUsageRows(runtime: RuntimeAdapters, paths: PathSet): number {
  return withStateDb(runtime, paths, (db) => {
    importUsageJsonl(runtime, paths, db);
    return db.query('DELETE FROM requests').run().changes;
  });
}

/** Store one usage row. Existing JSONL is imported once. Never throws. */
export function recordUsage(runtime: RuntimeAdapters, paths: PathSet, event: UsageEvent): void {
  try {
    withStateDb(runtime, paths, (db) => {
      importUsageJsonl(runtime, paths, db);
      insertUsageEvent(db, event);
    });
    const maxAge = usageRetentionMs(runtime, paths);
    pruneUsageOlderThan(runtime, usageDir(runtime, paths), maxAge, event.ts);
    pruneUsageRows(runtime, paths, maxAge, event.ts);
  } catch {
    /* usage must never break a request */
  }
}

export function readUsage(
  runtime: RuntimeAdapters,
  paths: PathSet,
  sinceMs: number,
  options: { client?: string } = {},
): UsageSummary {
  const cutoff = runtime.system.now() - sinceMs;
  try {
    return readUsageRows(runtime, paths, cutoff, options.client);
  } catch {
    return readUsageFiles(runtime, paths, cutoff, options.client);
  }
}

export function parseSince(input: string | undefined, fallbackMs = 7 * 86_400_000): number {
  if (!input) return fallbackMs;
  const match = input.match(/^(\d+)([mhdw])$/);
  if (!match) return fallbackMs;
  const units: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
  return Number(match[1]) * (units[match[2] as string] as number);
}
