// Bun test preload: every test run gets a throwaway OCPROXY_HOME, so code
// that resolves paths from the live environment (audit, inspector, logs,
// usage) can never write into the user's real home.
import { afterAll } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-test-home-'));
process.env.OCPROXY_HOME = root;
for (const key of [
  'OCPROXY_CONFIG_DIR',
  'OCPROXY_DATA_DIR',
  'OCPROXY_STATE_DIR',
  'OCPROXY_CACHE_DIR',
  'OCPROXY_LOG_DIR',
  'OCPROXY_RUNTIME_DIR',
]) {
  Reflect.deleteProperty(process.env, key);
}
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
