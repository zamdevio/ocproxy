import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendAudit, readAuditEntries } from './audit';
import { openStateDb, stateDbFile } from './db';
import { resolvePathSet } from './paths';
import { createBunRuntimeAdapters } from './runtime/bun';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];
const outerHome = process.env.OCPROXY_HOME;

function tempHome(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-audit-'));
  dirs.push(root);
  process.env.OCPROXY_HOME = root;
  for (const dir of ['', 'data', 'state', 'cache', 'logs', 'runtime']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ schema_version: 6 }), { mode: 0o600 });
  return root;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

test('appendAudit writes the database and leaves no audit JSONL', () => {
  const root = tempHome();
  appendAudit(runtime, { actor: 'cli', event: 'token.created', name: 'alice', prefix: 'ocp_alice' });
  expect(fs.existsSync(path.join(root, 'state', 'audit.jsonl'))).toBe(false);
});

test('appendAudit stores the event in the state database', () => {
  tempHome();
  appendAudit(runtime, { actor: 'cli', event: 'token.created', name: 'alice', prefix: 'ocp_alice' });
  const paths = resolvePathSet(runtime);
  const db = openStateDb(stateDbFile(runtime, paths));
  const row = db.query('SELECT actor, event, name, prefix FROM audit').get();
  db.close();
  expect(row).toEqual({ actor: 'cli', event: 'token.created', name: 'alice', prefix: 'ocp_alice' });
});

test('readAuditEntries imports audit JSONL once', () => {
  const root = tempHome();
  fs.writeFileSync(
    path.join(root, 'state', 'audit.jsonl'),
    `${JSON.stringify({ ts: '2026-12-30T00:00:00.000Z', actor: 'cli', event: 'token.created', name: 'alice' })}\n${JSON.stringify({ ts: '2026-12-30T00:01:00.000Z', actor: 'dashboard', event: 'token.removed', name: 'alice' })}\n`,
  );
  const paths = resolvePathSet(runtime);
  const first = readAuditEntries(runtime, paths);
  const second = readAuditEntries(runtime, paths);
  expect(first.map((row) => row.event)).toEqual(['token.created', 'token.removed']);
  expect(second).toHaveLength(2);
  const db = openStateDb(stateDbFile(runtime, paths));
  const count = db.query('SELECT COUNT(*) AS n FROM audit').get() as { n: number };
  db.close();
  expect(count.n).toBe(2);
});
