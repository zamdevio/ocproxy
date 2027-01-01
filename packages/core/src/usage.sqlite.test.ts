import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStateDb, stateDbFile } from './db';
import type { PathSet } from './paths';
import { createBunRuntimeAdapters } from './runtime/bun';
import { pruneUsageRows, readUsage, recordUsage } from './usage';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

function tempPaths(): PathSet {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-usage-'));
  dirs.push(root);
  const paths: PathSet = {
    config: path.join(root, 'config'),
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'logs'),
    runtime: path.join(root, 'runtime'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(paths.config, 'config.json'), JSON.stringify({ schema_version: 6 }), { mode: 0o600 });
  return paths;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

test('recordUsage writes the database and leaves no JSONL day file', () => {
  const paths = tempPaths();
  const ts = Date.parse('2026-12-30T12:00:00Z');
  recordUsage(runtime, paths, { ts, client: 'local', upstream: 'venice', status: 200 });
  expect(fs.existsSync(path.join(paths.state, 'usage', '2026-12-30.jsonl'))).toBe(false);
});

test('recordUsage stores the event in the state database', () => {
  const paths = tempPaths();
  const ts = Date.parse('2026-12-30T12:00:00Z');
  recordUsage(runtime, paths, {
    ts,
    client: 'local',
    upstream: 'venice',
    model: 'm',
    status: 200,
    ms: 12,
    bytesIn: 10,
    bytesOut: 20,
  });
  const db = openStateDb(stateDbFile(runtime, paths));
  const row = db.query('SELECT client, upstream, status, bytes_in FROM requests').get() as {
    client: string;
    upstream: string;
    status: number;
    bytes_in: number;
  };
  db.close();
  expect(row).toEqual({ client: 'local', upstream: 'venice', status: 200, bytes_in: 10 });
});

test('readUsage imports JSONL once and matches the file totals', () => {
  const paths = tempPaths();
  const ts = Date.parse('2026-12-30T12:00:00Z');
  const dir = path.join(paths.state, 'usage');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, '2026-12-30.jsonl'),
    `${JSON.stringify({ ts, client: 'local', upstream: 'venice', status: 200, ms: 10, bytesIn: 4, bytesOut: 8 })}\n${JSON.stringify({ ts: ts + 1, client: 'local', upstream: 'venice', status: 500, ms: 20, bytesIn: 1, bytesOut: 2, reason: 'free-gate-tools' })}\n`,
  );
  const first = readUsage(runtime, paths, 7 * 86_400_000);
  const second = readUsage(runtime, paths, 7 * 86_400_000);
  expect(first.totals.requests).toBe(2);
  expect(first.totals.errors).toBe(1);
  expect(first.totals.rejected).toBe(1);
  expect(first.byClient.local?.requests).toBe(2);
  expect(second.totals.requests).toBe(2);
  const db = openStateDb(stateDbFile(runtime, paths));
  const count = db.query('SELECT COUNT(*) AS n FROM requests').get() as { n: number };
  db.close();
  expect(count.n).toBe(2);
});

test('readUsage keeps recorded events after the JSONL day file is removed', () => {
  const paths = tempPaths();
  const ts = Date.now();
  recordUsage(runtime, paths, {
    ts,
    client: 'local',
    upstream: 'venice',
    status: 200,
    ms: 5,
    bytesIn: 3,
    bytesOut: 4,
  });
  const summary = readUsage(runtime, paths, 7 * 86_400_000);
  expect(summary.totals.requests).toBe(1);
  expect(summary.byUpstream.venice?.bytesIn).toBe(3);
});

test('readUsage buckets days in ui.timezone and reports bucket_zone (BUG-058)', () => {
  const paths = tempPaths();
  const zone = 'Asia/Shanghai';
  fs.writeFileSync(
    path.join(paths.config, 'config.json'),
    JSON.stringify({ schema_version: 6, ui: { timezone: zone } }),
    { mode: 0o600 },
  );
  // 20:00 UTC on 12-30 → already 12-31 in Shanghai.
  const ts = Date.parse('2026-12-30T20:00:00Z');
  recordUsage(runtime, paths, { ts, client: 'local', upstream: 'venice', status: 200 });
  const summary = readUsage(runtime, paths, 7 * 86_400_000);
  expect(summary.bucket_zone).toBe(zone);
  expect(summary.series.at(-1)?.day).toBe('2026-12-31');
  expect(summary.days).toEqual(['2026-12-31']);
});

test('usage reads fall back to the host zone when ui.timezone is unset', () => {
  const paths = tempPaths();
  const summary = readUsage(runtime, paths, 7 * 86_400_000);
  // Whatever the host zone is, it must be named in bucket_zone and match
  // dayInZone applied with the same zone.
  const hostZone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  })();
  expect(summary.bucket_zone).toBe(hostZone);
});

test('pruneUsageRows drops request rows older than the window', () => {
  const paths = tempPaths();
  const now = Date.parse('2026-12-30T12:00:00Z');
  fs.writeFileSync(
    path.join(paths.config, 'config.json'),
    JSON.stringify({ schema_version: 6, storage: { retention: { usage: 'never' } } }),
    { mode: 0o600 },
  );
  recordUsage(runtime, paths, { ts: Date.parse('2026-11-01T12:00:00Z'), status: 200, client: 'old' });
  recordUsage(runtime, paths, { ts: now, status: 200, client: 'new' });
  expect(pruneUsageRows(runtime, paths, 30 * 86_400_000, now)).toBe(1);
  const db = openStateDb(stateDbFile(runtime, paths));
  const rows = db.query('SELECT client FROM requests ORDER BY client').all() as { client: string }[];
  db.close();
  expect(rows).toEqual([{ client: 'new' }]);
});
