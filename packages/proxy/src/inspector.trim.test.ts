import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { readTraces, recordTrace } from './inspector';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];
const outerHome = process.env.OCPROXY_HOME;

function tempHome(storage: Record<string, unknown>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-trim-'));
  dirs.push(root);
  process.env.OCPROXY_HOME = root;
  for (const dir of ['', 'data', 'state', 'cache', 'logs', 'runtime']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ schema_version: 7, storage }), { mode: 0o600 });
  return root;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

test('cap is read at default 200 when config has no override', () => {
  tempHome({ inspector: { enabled: true } });
  const paths = resolvePathSet(runtime);
  expect(readTraces(runtime, 400, paths).length).toBe(0);
});

test('traceCap 3 caps at 3 newest', () => {
  tempHome({ inspector: { enabled: true, trace_cap: 3 } });
  const paths = resolvePathSet(runtime);
  recordTrace(runtime, {
    id: 't-0',
    timestamp: '2026-12-30T12:05:00.000Z',
    client: 'local',
    model: 'm',
    upstream: 'venice',
    method: 'POST',
    path: '/v1/chat/completions',
    status: 200,
    latency_ms: 1,
  });
  recordTrace(runtime, {
    id: 't-1',
    timestamp: '2026-12-30T12:04:00.000Z',
    client: 'local',
    model: 'm',
    upstream: 'venice',
    method: 'POST',
    path: '/v1/chat/completions',
    status: 200,
    latency_ms: 1,
  });
  recordTrace(runtime, {
    id: 't-2',
    timestamp: '2026-12-30T12:03:00.000Z',
    client: 'local',
    model: 'm',
    upstream: 'venice',
    method: 'POST',
    path: '/v1/chat/completions',
    status: 200,
    latency_ms: 1,
  });
  recordTrace(runtime, {
    id: 't-3',
    timestamp: '2026-12-30T12:02:00.000Z',
    client: 'local',
    model: 'm',
    upstream: 'venice',
    method: 'POST',
    path: '/v1/chat/completions',
    status: 200,
    latency_ms: 1,
  });
  recordTrace(runtime, {
    id: 't-4',
    timestamp: '2026-12-30T12:01:00.000Z',
    client: 'local',
    model: 'm',
    upstream: 'venice',
    method: 'POST',
    path: '/v1/chat/completions',
    status: 200,
    latency_ms: 1,
  });
  expect(readTraces(runtime, 400, paths).map((r) => r.id)).toEqual(['t-2', 't-1', 't-0']);
});

test('trace_cap null lets all traces through', () => {
  tempHome({ inspector: { enabled: true, trace_cap: null, retention: { inspector: 'never' } } });
  const paths = resolvePathSet(runtime);
  for (let i = 0; i < 15; i++) {
    recordTrace(runtime, {
      id: `t-${i}`,
      timestamp: '2026-12-30T12:00:00.000Z',
      client: 'local',
      model: 'm',
      upstream: 'venice',
      method: 'POST',
      path: '/v1/chat/completions',
      status: 200,
      latency_ms: 1,
    });
  }
  expect(readTraces(runtime, 400, paths).length).toBe(15);
});
