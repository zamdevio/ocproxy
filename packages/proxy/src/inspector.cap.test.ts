import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { traceCap } from './inspector';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];
const outerHome = process.env.OCPROXY_HOME;

function tempHome(storage: Record<string, unknown>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-cap-'));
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

test('traceCap defaults to 200 when no override', () => {
  tempHome({ inspector: { enabled: true } });
  expect(traceCap(runtime)).toBe(200);
});

test('traceCap reads storage.inspector.trace_cap from config', () => {
  tempHome({ inspector: { enabled: true, trace_cap: 50 } });
  expect(traceCap(runtime)).toBe(50);
});

test('traceCap null disables the count cap entirely', () => {
  tempHome({ inspector: { enabled: true, trace_cap: null, retention: { inspector: 'never' } } });
  expect(traceCap(runtime)).toBeNull();
});
