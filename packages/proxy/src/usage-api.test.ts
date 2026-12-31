import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordUsage, resolvePathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createProxyHandler } from './handler';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];
const prevHome = process.env.OCPROXY_HOME;

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (prevHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = prevHome;
});

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-usage-api-'));
  dirs.push(dir);
  process.env.OCPROXY_HOME = dir;
  const configPath = path.join(dir, 'config.json');
  const proxyToken = 'ocp_proxy_token_1234567890';
  const usageToken = 'ocp_usage_token_1234567890';
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      port: 7410,
      upstreams: { demo: { type: 'openai', base_url: 'http://127.0.0.1:9/v1', enabled: true } },
      clients: {
        prox: { token_hash: runtime.crypto.sha256(proxyToken), upstreams: ['demo'], scopes: ['proxy'] },
        reader: { token_hash: runtime.crypto.sha256(usageToken), scopes: ['usage'] },
      },
    }),
    { mode: 0o600 },
  );
  fs.chmodSync(configPath, 0o600);
  const paths = resolvePathSet(runtime);
  const now = runtime.system.now();
  recordUsage(runtime, paths, {
    ts: now - 60_000,
    client: 'reader',
    upstream: 'demo',
    status: 200,
    ms: 12,
    bytesIn: 10,
  });
  recordUsage(runtime, paths, {
    ts: now - 30_000,
    client: 'reader',
    upstream: 'demo',
    status: 500,
    ms: 30,
    bytesIn: 5,
  });
  recordUsage(runtime, paths, { ts: now - 10_000, client: 'other', upstream: 'demo', status: 200, ms: 7, bytesIn: 1 });
  const handler = createProxyHandler({ configPath, runtime });
  return { handler, proxyToken, usageToken, paths };
}

function usageGet(handler: (req: Request) => Promise<Response>, token: string, query = '') {
  return handler(
    new Request(`http://127.0.0.1:7410/v1/usage${query}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
  );
}

describe('GET /v1/usage', () => {
  test('a usage-scoped token reads only its own rows', async () => {
    const { handler, usageToken } = fixture();
    const res = await usageGet(handler, usageToken);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      totals: { requests: number; errors: number };
      byClient: Record<string, { requests: number }>;
      series: Array<{ requests: number }>;
    };
    expect(body.totals.requests).toBe(2);
    expect(body.totals.errors).toBe(1);
    expect(Object.keys(body.byClient)).toEqual(['reader']);
    expect(body.series.reduce((sum, d) => sum + d.requests, 0)).toBe(2);
  });

  test('a proxy-only token is refused with 403', async () => {
    const { handler, proxyToken } = fixture();
    const res = await usageGet(handler, proxyToken);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toContain('usage scope');
  });

  test('missing token is 401', async () => {
    const { handler } = fixture();
    const res = await handler(new Request('http://127.0.0.1:7410/v1/usage'));
    expect(res.status).toBe(401);
  });

  test('a usage-only token cannot call the proxy data plane', async () => {
    const { handler, usageToken } = fixture();
    const res = await handler(
      new Request('http://127.0.0.1:7410/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${usageToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'demo:m', messages: [{ role: 'user', content: 'hi' }] }),
      }),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toContain('proxy scope');
  });

  test('POST is rejected with 405', async () => {
    const { handler, usageToken } = fixture();
    const res = await handler(
      new Request('http://127.0.0.1:7410/v1/usage', {
        method: 'POST',
        headers: { authorization: `Bearer ${usageToken}` },
      }),
    );
    expect(res.status).toBe(405);
  });
});
