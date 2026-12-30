import { loadConfig } from './config';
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

function dayOf(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

/** Append-only JSONL: safe under concurrency, aggregated on read. Never throws. */
export function recordUsage(runtime: RuntimeAdapters, paths: PathSet, event: UsageEvent): void {
  try {
    const dir = usageDir(runtime, paths);
    runtime.fs.mkdirp(dir);
    runtime.fs.appendText(runtime.path.join(dir, `${dayOf(event.ts)}.jsonl`), `${JSON.stringify(event)}\n`);
    let preset = DEFAULT_RETENTION.usage;
    try {
      preset = resolveRetention(
        loadConfig(configFile(runtime, resolvePathSet(runtime)), runtime).storage?.retention,
      ).usage;
    } catch {
      /* keep the default window when config cannot be read */
    }
    pruneUsageOlderThan(runtime, dir, retentionMs(preset), event.ts);
  } catch {
    /* usage must never break a request */
  }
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
}

export function readUsage(runtime: RuntimeAdapters, paths: PathSet, sinceMs: number): UsageSummary {
  const dir = usageDir(runtime, paths);
  const cutoff = runtime.system.now() - sinceMs;
  const summary: UsageSummary = { totals: emptyTotals(), byClient: {}, byUpstream: {}, days: [], series: [] };
  const byDay = new Map<string, UsageDay>();
  if (runtime.fs.statKind(dir) !== 'directory') return summary;

  for (const entry of runtime.fs.listDir(dir)) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.jsonl')) continue;
    const day = entry.name.slice(0, 10);
    const lines = runtime.fs.readText(runtime.path.join(dir, entry.name)).split('\n');
    let used = false;
    for (const line of lines) {
      if (!line.trim()) continue;
      let event: UsageEvent;
      try {
        event = JSON.parse(line) as UsageEvent;
      } catch {
        continue;
      }
      if (event.ts < cutoff) continue;
      used = true;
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
    if (used) summary.days.push(day);
  }
  summary.days.sort();
  summary.series = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  if (summary.series.length >= 2) {
    const previous = summary.series[summary.series.length - 2]?.requests ?? 0;
    const latest = summary.series[summary.series.length - 1]?.requests ?? 0;
    if (previous > 0) summary.totals.deltaRequests = Math.round(((latest - previous) / previous) * 1000) / 10;
  }
  return summary;
}

export function parseSince(input: string | undefined, fallbackMs = 7 * 86_400_000): number {
  if (!input) return fallbackMs;
  const match = input.match(/^(\d+)([mhdw])$/);
  if (!match) return fallbackMs;
  const units: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
  return Number(match[1]) * (units[match[2] as string] as number);
}
