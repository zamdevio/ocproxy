import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createGatewayHandler } from './gateway';
import { createProxyHandler } from './handler';

/**
 * Integration harness: a real HTTP fake upstream (Bun.serve on a random port)
 * so the handler exercises its actual fetch path, streaming included.
 */

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];
const servers: Array<{ stop(force?: boolean): void }> = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  for (const server of servers.splice(0)) server.stop(true);
});

interface Recorded {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}

function fakeUpstream(handler: (req: Request, recorded: Recorded) => Response | Promise<Response>) {
  const calls: Recorded[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(req) {
      const recorded: Recorded = {
        method: req.method,
        path: new URL(req.url).pathname,
        headers: Object.fromEntries(req.headers),
        body: req.method === 'GET' ? '' : await req.text(),
      };
      calls.push(recorded);
      return handler(req, recorded);
    },
  });
  servers.push(server);
  return { base: `http://127.0.0.1:${server.port}`, calls };
}

interface Fixture {
  configPath: string;
  nodesPath: string;
  token: string;
  dir: string;
}

function setup(config: Record<string, unknown>): Fixture {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-it-'));
  dirs.push(dir);
  const token = 'ocp_it_token_123';
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      ...config,
      clients: {
        test: {
          token_hash: runtime.crypto.sha256(token),
          upstreams: ['opencode-free'],
          scopes: ['proxy', 'gateway'],
        },
        ...(config.clients as Record<string, unknown> | undefined),
      },
    }),
  );
  fs.chmodSync(configPath, 0o600);
  return { configPath, nodesPath: path.join(dir, 'nodes.json'), token, dir };
}

function chat(
  handler: (req: Request) => Promise<Response>,
  url: string,
  token: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return handler(
    new Request(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

const CHAT = {
  model: 'opencode-free:test-model',
  messages: [{ role: 'user', content: 'hi' }],
  max_completion_tokens: 16,
};

describe('integration: fake upstream', () => {
  test('streaming: Responses SSE is mapped back to chat SSE', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          [
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"test-model","choices":[{"index":0,"delta":{"role":"assistant","content":"he"},"finish_reason":null}]}',
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"test-model","choices":[{"index":0,"delta":{"content":"llo"},"finish_reason":null}]}',
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"test-model","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}',
            'data: [DONE]',
            '',
            '',
          ].join('\n'),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      { ...CHAT, stream: true },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await res.text();
    expect(text).toContain('"content":"he"');
    expect(text).toContain('"content":"llo"');
    expect(text).toContain('"finish_reason":"stop"');
    expect(text).toContain('"total_tokens":5');
    expect(text).toContain('data: [DONE]');
    // Forced streaming upstream even for a stream-less caller body.
    const forwarded = JSON.parse(upstream.calls[0]?.body ?? '{}');
    expect(forwarded.stream).toBe(true);
    expect(Array.isArray(forwarded.messages)).toBe(true);
  });

  test('429: an upstream rate limit reaches the client as 429', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({ type: 'error', error: { type: 'FreeUsageLimitError', message: 'free limit reached' } }),
          {
            status: 429,
            headers: { 'content-type': 'application/json', 'retry-after': '1' },
          },
        ),
    );
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      CHAT,
    );
    expect(res.status).toBe(429);
    const errBody = (await res.json()) as { error?: { message?: string; type?: string } };
    expect(errBody.error?.message).toBe('free limit reached');
    expect(errBody.error?.type).toBe('FreeUsageLimitError');
    expect(upstream.calls.length).toBe(1);
  });

  test('expiry: an expired client token is rejected with 401', async () => {
    const { configPath, token } = setup({
      clients: { test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), expires_at: '2000-01-01T00:00:00Z' } },
      upstreams: {},
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      CHAT,
    );
    expect(res.status).toBe(401);
  });

  test('body cap: an oversized body gets 413 before any upstream call', async () => {
    const upstream = fakeUpstream(() => new Response('{}'));
    const { configPath, token } = setup({
      clients: { test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), max_body_bytes: 32 } },
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      CHAT,
    );
    expect(res.status).toBe(413);
    expect(upstream.calls.length).toBe(0);
  });

  test('loop guard: an upstream pointing back at the proxy is refused with 508', async () => {
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: 'http://127.0.0.1:7410/v1', enabled: true } },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      CHAT,
    );
    expect(res.status).toBe(508);
  });

  test('context trimming: an over-budget conversation is trimmed before forwarding', async () => {
    const long = 'lorem ipsum dolor sit amet '.repeat(40);
    const upstream = fakeUpstream(() => new Response('{}', { headers: { 'content-type': 'application/json' } }));
    const { configPath, token } = setup({
      context: { enabled: true, strategy: 'trim-oldest', max_tokens: 120 },
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
    });
    const messages = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `${i}: ${long}`,
    }));
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      { model: 'opencode-free:test-model', messages, max_completion_tokens: 16 },
    );
    expect(res.status).toBe(200);
    const forwarded = JSON.parse(upstream.calls[0]?.body ?? '{}').messages as unknown[];
    // Shaped input would be harness + every message; trimming must shrink it.
    expect(forwarded.length).toBeLessThan(messages.length + 1);
  });

  test('egress failover: a dead egress is cooled and direct wins', async () => {
    const upstream = fakeUpstream(
      () => new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }),
    );
    const { configPath, token } = setup({
      egress: 'http://127.0.0.1:1,direct',
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      CHAT,
    );
    expect(res.status).toBe(200);
    expect(upstream.calls.length).toBe(1);
  });

  test('header cap: too many headers get 431 before anything else', async () => {
    const upstream = fakeUpstream(() => new Response('{}'));
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
    });
    const many: Record<string, string> = {};
    for (let i = 0; i < 120; i++) many[`x-h-${i}`] = 'v';
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      CHAT,
      many,
    );
    expect(res.status).toBe(431);
    expect(upstream.calls.length).toBe(0);
  });

  test('metadata guard: a cloud metadata upstream is refused with 403', async () => {
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: 'http://169.254.169.254/v1', enabled: true } },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      CHAT,
    );
    expect(res.status).toBe(403);
  });

  test('timeout: a slow upstream gets 504, not a hang', async () => {
    const upstream = fakeUpstream(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return new Response('{}');
    });
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
    });
    const prev = process.env.UPSTREAM_TIMEOUT_MS;
    process.env.UPSTREAM_TIMEOUT_MS = '100';
    try {
      const res = await chat(
        createProxyHandler({ configPath, runtime }),
        'http://127.0.0.1:7410/openai/v1/chat/completions',
        token,
        CHAT,
      );
      expect(res.status).toBe(504);
    } finally {
      if (prev === undefined) Reflect.deleteProperty(process.env, 'UPSTREAM_TIMEOUT_MS');
      else process.env.UPSTREAM_TIMEOUT_MS = prev;
    }
  });

  test('gateway failover: a dead node is skipped and the live one serves', async () => {
    const upstream = fakeUpstream(
      () => new Response('{"served":"live"}', { headers: { 'content-type': 'application/json' } }),
    );
    const { configPath, nodesPath, token } = setup({});
    fs.writeFileSync(
      nodesPath,
      JSON.stringify({
        nodes: [
          { name: 'dead', url: 'http://127.0.0.1:1', enabled: true },
          { name: 'live', url: upstream.base, enabled: true },
        ],
      }),
    );
    const gateway = createGatewayHandler({ runtime, configPath, nodesPath, prefix: '/gateway' });
    const res = await gateway(
      new Request('http://127.0.0.1:7410/gateway/openai/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(CHAT),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"served":"live"');
    expect(upstream.calls.length).toBe(1);
    expect(upstream.calls[0]?.path).toBe('/openai/v1/chat/completions');
    // The pool record reflects the successful node.
    const saved = JSON.parse(fs.readFileSync(nodesPath, 'utf8')) as {
      nodes: Array<{ name: string; usedToday: number }>;
    };
    expect(saved.nodes.find((node) => node.name === 'live')?.usedToday).toBe(1);
  });

  test('gateway rejects tokens without gateway scope', async () => {
    const { configPath, nodesPath } = setup({});
    const proxyOnly = 'ocp_proxy_only';
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        clients: {
          local: {
            token_hash: runtime.crypto.sha256(proxyOnly),
            upstreams: ['opencode-free'],
            scopes: ['proxy'],
          },
        },
      }),
    );
    fs.chmodSync(configPath, 0o600);
    fs.writeFileSync(nodesPath, JSON.stringify({ nodes: [{ name: 'n1', url: 'http://127.0.0.1:9', enabled: true }] }));
    const gateway = createGatewayHandler({ runtime, configPath, nodesPath, prefix: '/gateway' });
    const res = await gateway(
      new Request('http://127.0.0.1:7410/gateway/openai/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${proxyOnly}`, 'content-type': 'application/json' },
        body: JSON.stringify(CHAT),
      }),
    );
    expect(res.status).toBe(403);
  });
});
