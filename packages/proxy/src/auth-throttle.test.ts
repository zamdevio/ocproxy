import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createProxyHandler } from './handler';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-auth-'));
  dirs.push(dir);
  const token = 'ocp_good_token';
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      clients: { test: { token_hash: runtime.crypto.sha256(token), scopes: ['proxy'] } },
      upstreams: { demo: { type: 'openai-compatible', base_url: 'https://example.invalid/v1' } },
    }),
    { mode: 0o600 },
  );
  return {
    token,
    handle: createProxyHandler({ configPath, runtime, nodesPath: path.join(dir, 'nodes.json') }),
  };
}

describe('data-plane auth throttle', () => {
  test('tunnel callers are throttled per forwarded client, not as one loopback bucket', async () => {
    const { handle, token } = setup();
    const hop = {
      'x-ocproxy-peer': '127.0.0.1',
      host: 'dash.trycloudflare.com',
    };
    for (let i = 0; i < 8; i++) {
      const failed = await handle(
        new Request('https://dash.trycloudflare.com/v1/models', {
          headers: { ...hop, authorization: `Bearer wrong-${i}`, 'cf-connecting-ip': '203.0.113.20' },
        }),
      );
      expect(failed.status).toBe(401);
    }
    const blocked = await handle(
      new Request('https://dash.trycloudflare.com/v1/models', {
        headers: { ...hop, authorization: 'Bearer wrong-again', 'cf-connecting-ip': '203.0.113.20' },
      }),
    );
    expect(blocked.status).toBe(429);
    const other = await handle(
      new Request('https://dash.trycloudflare.com/v1/models', {
        headers: { ...hop, authorization: `Bearer ${token}`, 'cf-connecting-ip': '203.0.113.21' },
      }),
    );
    expect(other.status).not.toBe(429);
  });
});
