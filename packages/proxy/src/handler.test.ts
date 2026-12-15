import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createProxyHandler } from './handler';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

interface Fixture {
  configPath: string;
  token: string;
}

function setup(upstreams: Record<string, unknown>, enabled: boolean): Fixture {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-handler-'));
  dirs.push(dir);
  const token = 'ocp_test_token_123';
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      upstreams,
      clients: { test: { token_hash: runtime.crypto.sha256(token), upstreams: ['opencode-free'] } },
    }),
  );
  fs.chmodSync(configPath, 0o600);
  return { configPath, token };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function request(url: string, token: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('disabled built-in upstream', () => {
  test('requests get a clear 403 while disabled', async () => {
    const { configPath, token } = setup(
      { 'opencode-free': { type: 'opencode-free', base_url: 'https://mirror.example/v1' } },
      false,
    );
    const handler = createProxyHandler({ configPath, runtime });
    const res = await handler(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', token, {
        model: 'opencode-free:test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string; hint: string };
    expect(body.error).toContain('disabled');
    expect(body.hint).toContain('ocproxy upstream enable opencode-free');
  });

  test('an enabled upstream passes the gate and fails at the (fake) upstream', async () => {
    const { configPath, token } = setup(
      { 'opencode-free': { type: 'opencode-free', base_url: 'https://mirror.example/v1', enabled: true } },
      true,
    );
    const handler = createProxyHandler({ configPath, runtime });
    const res = await handler(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', token, {
        model: 'test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    // The gate is open; the unreachable mirror makes it a 502, not a 403/400.
    expect(res.status).toBe(502);
  });
});
