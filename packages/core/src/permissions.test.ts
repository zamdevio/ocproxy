import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from './config';
import { assertPrivateFile } from './permissions';
import { createBunRuntimeAdapters } from './runtime/bun';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

test('refuses a group-readable config and names the chmod fix', () => {
  if (process.platform === 'win32') return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-perm-'));
  dirs.push(dir);
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ port: 7410 }));
  fs.chmodSync(file, 0o644);
  expect(() => assertPrivateFile(file)).toThrow(/chmod 600/);
  expect(() => loadConfig(file, runtime)).toThrow(/chmod 600/);
  fs.chmodSync(file, 0o600);
  expect(loadConfig(file, runtime).port).toBe(7410);
});
