import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createUnifiedHandler } from './server';
import type { CliContext } from './types';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const ADMIN = 'dashboard-admin-token';
const NODE_TOKEN = 'ocp_node_session_token';
const CLIENT_TOKEN = 'ocp_regular_client_token';

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-node-info-'));
  dirs.push(home);
  const paths: PathSet = {
    config: path.join(home, 'config'),
    data: path.join(home, 'data'),
    state: path.join(home, 'state'),
    cache: path.join(home, 'cache'),
    logs: path.join(home, 'logs'),
    runtime: path.join(home, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const runtime = createBunRuntimeAdapters();
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      port: 7410,
      ui: { token_hash: runtime.crypto.sha256(ADMIN), token_prefix: ADMIN.slice(0, 12) },
      clients: {
        worker: {
          token_hash: runtime.crypto.sha256(NODE_TOKEN),
          token_prefix: NODE_TOKEN.slice(0, 12),
          node_link: true,
        },
        cursor: {
          token_hash: runtime.crypto.sha256(CLIENT_TOKEN),
          token_prefix: CLIENT_TOKEN.slice(0, 12),
        },
      },
    }),
    { mode: 0o600 },
  );
  const ctx: CliContext = { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
  return { handle: createUnifiedHandler(ctx) };
}

describe('node-info fingerprint', () => {
  test('anonymous callers get host_id only', async () => {
    const { handle } = setup();
    const res = await handle(new Request('http://127.0.0.1:7410/api/node-info'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(typeof body.host_id).toBe('string');
    expect(body.host_id).toBeTruthy();
    expect(body).not.toHaveProperty('hostname');
    expect(body).not.toHaveProperty('user');
    expect(body).not.toHaveProperty('os');
    expect(body).not.toHaveProperty('arch');
    expect(Object.keys(body)).toEqual(['host_id']);
  });

  test('a node-session token can read the full fingerprint', async () => {
    const { handle } = setup();
    const res = await handle(
      new Request('http://127.0.0.1:7410/api/node-info', {
        headers: { authorization: `Bearer ${NODE_TOKEN}` },
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(typeof body.hostname).toBe('string');
    expect(typeof body.user).toBe('string');
    expect(typeof body.host_id).toBe('string');
    expect(body.os).toBeTruthy();
    expect(body.arch).toBeTruthy();
  });

  test('a regular API token still gets host_id only', async () => {
    const { handle } = setup();
    const res = await handle(
      new Request('http://127.0.0.1:7410/api/node-info', {
        headers: { authorization: `Bearer ${CLIENT_TOKEN}` },
      }),
    );
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(['host_id']);
    expect(body).not.toHaveProperty('hostname');
  });
});
