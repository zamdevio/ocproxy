import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStateDb, resolvePathSet, stateDbFile } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { mediaDir, pruneInspectorOlderThan, readTraces, recordTrace } from './inspector';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];
const outerHome = process.env.OCPROXY_HOME;

function tempHome(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-inspector-'));
  dirs.push(root);
  process.env.OCPROXY_HOME = root;
  for (const dir of ['', 'data', 'state', 'cache', 'logs', 'runtime']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  fs.writeFileSync(
    path.join(root, 'config.json'),
    JSON.stringify({ schema_version: 6, storage: { inspector: { enabled: true }, retention: { inspector: 'never' } } }),
    { mode: 0o600 },
  );
  return root;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

test('recordTrace writes the database and leaves no inspector JSONL', () => {
  const root = tempHome();
  recordTrace(runtime, {
    id: 'trace-db-only',
    timestamp: '2026-12-30T12:00:00.000Z',
    client: 'local',
    model: 'm',
    upstream: 'venice',
    method: 'POST',
    path: '/v1/chat/completions',
    status: 200,
    latency_ms: 12,
  });
  expect(fs.existsSync(path.join(root, 'data', 'inspector.jsonl'))).toBe(false);
});

test('recordTrace stores the trace in the state database', () => {
  tempHome();
  recordTrace(runtime, {
    id: 'trace-db',
    timestamp: '2026-12-30T12:00:00.000Z',
    client: 'local',
    model: 'm',
    upstream: 'venice',
    method: 'POST',
    path: '/v1/chat/completions',
    status: 200,
    latency_ms: 12,
  });
  const paths = resolvePathSet(runtime);
  const db = openStateDb(stateDbFile(runtime, paths));
  const row = db.query('SELECT id, client, status FROM inspector_traces').get();
  db.close();
  expect(row).toEqual({ id: 'trace-db', client: 'local', status: 200 });
});

test('readTraces imports inspector JSONL and prune removes the row and its media', () => {
  const root = tempHome();
  const media = path.join(root, 'data', 'inspector-media', 'old-trace');
  fs.mkdirSync(media, { recursive: true });
  fs.writeFileSync(path.join(media, 'shot.png'), 'png');
  fs.writeFileSync(
    path.join(root, 'data', 'inspector.jsonl'),
    `${JSON.stringify({ id: 'old-trace', timestamp: '2026-12-01T00:00:00.000Z', client: 'local', model: 'm', upstream: 'venice', method: 'POST', path: '/v1/chat/completions', status: 200, latency_ms: 4 })}\n${JSON.stringify({ id: 'new-trace', timestamp: '2026-12-30T00:00:00.000Z', client: 'local', model: 'm', upstream: 'venice', method: 'POST', path: '/v1/chat/completions', status: 200, latency_ms: 5 })}\n`,
  );
  expect(readTraces(runtime, 200).map((row) => row.id)).toEqual(['old-trace', 'new-trace']);
  const paths = resolvePathSet(runtime);
  const imported = openStateDb(stateDbFile(runtime, paths));
  expect((imported.query('SELECT COUNT(*) AS n FROM inspector_traces').get() as { n: number }).n).toBe(2);
  imported.close();
  const removed = pruneInspectorOlderThan(runtime, 7 * 86_400_000);
  expect(removed).toBe(1);
  expect(readTraces(runtime, 200).map((row) => row.id)).toEqual(['new-trace']);
  expect(runtime.fs.statKind(mediaDir(runtime, 'old-trace'))).toBe('missing');
  const kept = openStateDb(stateDbFile(runtime, paths));
  const ids = kept.query('SELECT id FROM inspector_traces ORDER BY id').all() as { id: string }[];
  kept.close();
  expect(ids).toEqual([{ id: 'new-trace' }]);
});
