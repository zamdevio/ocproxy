import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readUsage, resolvePathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createProxyHandler } from './handler';
import { readTraces } from './inspector';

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
  search: string;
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
        search: new URL(req.url).search,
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
  const configured = { ...config } as Record<string, unknown>;
  const upstreams = configured.upstreams as Record<string, Record<string, unknown>> | undefined;
  if (upstreams?.['opencode-free'] && upstreams['opencode-free'].formats === undefined) {
    upstreams['opencode-free'] = {
      ...upstreams['opencode-free'],
      formats: [{ type: 'openai', probe: 'passed' }],
    };
  }
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      ...configured,
      clients: {
        test: {
          token_hash: runtime.crypto.sha256(token),
          upstreams: ['opencode-free'],
          scopes: ['proxy'],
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
      free_lane: { harness_prompt: true },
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

  test('empty message content is normalized before native forwarding', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }), {
          headers: { 'content-type': 'application/json' },
        }),
    );
    const { configPath, token } = setup({
      upstreams: {
        'opencode-free': {
          type: 'openai',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-test',
          enabled: true,
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      {
        model: 'test-model',
        max_completion_tokens: 16,
        messages: [
          { role: 'user', content: 'hi' },
          {
            role: 'assistant',
            content: [],
            tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'Read', arguments: '{}' } }],
          },
          { role: 'tool', tool_call_id: 'call_1', content: 'ok' },
          { role: 'user', content: '' },
          {
            role: 'assistant',
            content: [
              { type: 'text', text: '' },
              { type: 'text', text: 'visible' },
            ],
          },
        ],
      },
    );
    expect(res.status).toBe(200);
    const forwarded = JSON.parse(upstream.calls[0]?.body ?? '{}') as {
      messages?: Array<{ role?: string; content?: unknown; tool_calls?: unknown[] }>;
    };
    expect(forwarded.messages?.[1]?.content).toBeNull();
    expect(forwarded.messages?.[1]?.tool_calls).toHaveLength(1);
    expect(forwarded.messages?.[3]?.content).toBe(' ');
    expect(forwarded.messages?.[4]?.content).toEqual([{ type: 'text', text: 'visible' }]);
  });

  test('truncated 200 stream gets a synthetic terminal frame', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          [
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"he"},"finish_reason":null}]}',
            '',
          ].join('\n'),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-trunc-'));
    dirs.push(home);
    const previousHome = process.env.OCPROXY_HOME;
    process.env.OCPROXY_HOME = home;
    try {
      const { configPath, token } = setup({
        storage: { inspector: { enabled: true } },
        upstreams: {
          'opencode-free': { type: 'openai', base_url: `${upstream.base}/v1`, api_key: 'sk-upstream', enabled: true },
        },
      });
      const res = await chat(
        createProxyHandler({ configPath, runtime }),
        'http://127.0.0.1:7410/openai/v1/chat/completions',
        token,
        { model: 'opencode-free:m', messages: [{ role: 'user', content: 'hi' }], stream: true },
      );
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain('upstream stream ended before a terminal event');
      expect(text).toContain('data: [DONE]');
      const auditLines = fs.readFileSync(path.join(home, 'logs', 'proxy.jsonl'), 'utf8');
      expect(auditLines).toContain('stream ended before a terminal event');
      const trace = readTraces(runtime, 20).find((row) => row.path === '/openai/v1/chat/completions');
      expect(trace?.truncated).toBe(true);
    } finally {
      if (previousHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
      else process.env.OCPROXY_HOME = previousHome;
    }
  });

  test('empty 200 stream fails over to the next provider', async () => {
    const empty = fakeUpstream(
      () => new Response('', { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    );
    const good = fakeUpstream(
      () =>
        new Response(
          [
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}',
            'data: [DONE]',
            '',
            '',
          ].join('\n'),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: {
          token_hash: runtime.crypto.sha256('ocp_it_token_123'),
          upstreams: ['a', 'b'],
          scopes: ['proxy'],
        },
      },
      upstreams: {
        a: { type: 'openai', base_url: `${empty.base}/v1`, api_key: 'sk-a', enabled: true },
        b: { type: 'openai', base_url: `${good.base}/v1`, api_key: 'sk-b', enabled: true },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      { model: 'a:m', messages: [{ role: 'user', content: 'hi' }], stream: true },
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"content":"ok"');
    expect(empty.calls).toHaveLength(1);
    expect(good.calls).toHaveLength(1);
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
      free_lane: { harness_prompt: true },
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

  test('provider responses drop set-cookie and carry sandbox headers', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }), {
          headers: {
            'content-type': 'text/html',
            'set-cookie': 'provider=secret',
          },
        }),
    );
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
      free_lane: { harness_prompt: true },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      CHAT,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  describe('free gate rejections', () => {
    const refusal = () =>
      new Response(
        JSON.stringify({
          type: 'error',
          error: { type: 'FreeUsageLimitError', message: 'Free usage limit reached. Free models work in OpenCode' },
        }),
        { status: 429, headers: { 'content-type': 'application/json' } },
      );
    const FOREIGN_TOOL = { type: 'function', function: { name: 'codebase_search', parameters: { type: 'object' } } };
    const twoFreeUpstreams = (base: string, client: Record<string, unknown> = {}) =>
      setup({
        upstreams: {
          'opencode-free': { type: 'opencode-free', base_url: `${base}/v1`, enabled: true },
          'opencode-free-b': { type: 'opencode-free', base_url: `${base}/v1`, enabled: true },
        },
        clients: {
          test: {
            token_hash: runtime.crypto.sha256('ocp_it_token_123'),
            upstreams: ['opencode-free', 'opencode-free-b'],
            scopes: ['proxy'],
            ...client,
          },
        },
      });

    test('with client tools merged: labelled, passed through, no failover walk', async () => {
      const upstream = fakeUpstream(refusal);
      const { configPath, token } = twoFreeUpstreams(upstream.base);
      const res = await chat(
        createProxyHandler({ configPath, runtime }),
        'http://127.0.0.1:7410/openai/v1/chat/completions',
        token,
        { ...CHAT, tools: [FOREIGN_TOOL] },
      );
      expect(res.status).toBe(429);
      expect(res.headers.get('x-ocproxy-reason')).toBe('free-gate-tools');
      const errBody = (await res.json()) as { error?: { type?: string } };
      expect(errBody.error?.type).toBe('FreeUsageLimitError');
      expect(upstream.calls.length).toBe(1);
    });

    test('without client tools: may be real quota, so failover still walks', async () => {
      const upstream = fakeUpstream(refusal);
      const { configPath, token } = twoFreeUpstreams(upstream.base);
      const res = await chat(
        createProxyHandler({ configPath, runtime }),
        'http://127.0.0.1:7410/openai/v1/chat/completions',
        token,
        CHAT,
      );
      expect(res.status).toBe(429);
      expect(res.headers.get('x-ocproxy-reason')).toBeNull();
      expect(upstream.calls.length).toBe(2);
    });

    test('per-client tools_mode template keeps client tools out of the roster', async () => {
      const upstream = fakeUpstream(refusal);
      const { configPath, token } = twoFreeUpstreams(upstream.base, { tools_mode: 'template' });
      await chat(
        createProxyHandler({ configPath, runtime }),
        'http://127.0.0.1:7410/openai/v1/chat/completions',
        token,
        { ...CHAT, tools: [FOREIGN_TOOL] },
      );
      const forwarded = JSON.parse(upstream.calls[0]?.body ?? '{}') as {
        tools?: Array<{ function?: { name?: string } }>;
      };
      expect(forwarded.tools?.length).toBeGreaterThan(0);
      expect(forwarded.tools?.some((t) => t.function?.name === 'codebase_search')).toBe(false);
    });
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
      free_lane: { harness_prompt: true },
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
      free_lane: { harness_prompt: true },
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

  describe('non-chat passthrough (bind-coherence for the data plane)', () => {
    const PASSTHROUGH_UPSTREAM = (base: string) => ({
      'opencode-free': {
        type: 'openai-compatible',
        base_url: `${base}/v1`,
        api_key: 'sk-local',
        enabled: true,
        // Only anthropic passed: a chat request to /v1/chat/completions would
        // convert; passthrough routes must skip the gate entirely.
        formats: [{ type: 'anthropic', probe: 'passed' }],
      },
    });
    const MULTIPLE_UPSTREAMS = (base: string) => ({
      clients: {
        test: {
          token_hash: runtime.crypto.sha256('ocp_it_token_123'),
          upstreams: ['opencode-free', 'opencode-free-b'],
          scopes: ['proxy'],
        },
      },
      upstreams: {
        'opencode-free': {
          type: 'openai-compatible',
          base_url: `${base}/v1`,
          api_key: 'sk-local',
          enabled: true,
          formats: [{ type: 'anthropic', probe: 'passed' }],
        },
        'opencode-free-b': {
          type: 'openai-compatible',
          base_url: `${base}/v1`,
          api_key: 'sk-local-b',
          enabled: true,
          formats: [{ type: 'anthropic', probe: 'passed' }],
        },
      },
    });

    test('embeddings JSON passes through on the original path, untouched', async () => {
      const upstream = fakeUpstream(
        () => new Response('{"object":"list"}', { headers: { 'content-type': 'application/json' } }),
      );
      const { configPath, token } = setup({ upstreams: PASSTHROUGH_UPSTREAM(upstream.base) });
      const body = '{"model":"text-embedding-3-small","input":"hello world"}';
      const res = await chat(
        createProxyHandler({ configPath, runtime }),
        'http://127.0.0.1:7410/openai/v1/embeddings',
        token,
        body,
      );
      expect(res.status).toBe(200);
      expect(upstream.calls.length).toBe(1);
      expect(upstream.calls[0]?.path).toBe('/v1/embeddings');
      // Byte-for-byte: no chat decode, no model rewrite, no context trim.
      expect(upstream.calls[0]?.body).toBe(body);
    });

    test('multipart image upload preserves content-type and bytes (forced upstream)', async () => {
      const upstream = fakeUpstream(() => new Response('{"created":1}'));
      const { configPath, token } = setup({
        clients: {
          test: {
            token_hash: runtime.crypto.sha256('ocp_it_token_123'),
            upstreams: ['opencode-free'],
            scopes: ['proxy'],
          },
        },
        upstreams: {
          'opencode-free': {
            type: 'openai-compatible',
            base_url: `${upstream.base}/v1`,
            api_key: 'sk-local',
            enabled: true,
            formats: [{ type: 'anthropic', probe: 'passed' }],
          },
        },
      });
      const boundary = '----ocproxy-it';
      const raw = [
        `--${boundary}`,
        'Content-Disposition: form-data; name="model"',
        '',
        'dall-e-3',
        `--${boundary}`,
        'Content-Disposition: form-data; name="image"; filename="pixel.png"',
        'Content-Type: image/png',
        '',
        '\u0000\u0001\u0002\uFFFDbinary',
        `--${boundary}--`,
        '',
      ].join('\r\n');
      const res = await new Promise<Response>((resolve) =>
        resolve(
          createProxyHandler({ configPath, runtime })(
            new Request('http://127.0.0.1:7410/openai/v1/images/edits?model=compat:dall-e-3', {
              method: 'POST',
              headers: {
                authorization: `Bearer ${token}`,
                'content-type': `multipart/form-data; boundary=${boundary}`,
              },
              body: Buffer.from(raw, 'latin1'),
            }),
          ),
        ),
      );
      expect(res.status).toBe(200);
      expect(upstream.calls.length).toBe(1);
      expect(upstream.calls[0]?.path).toBe('/v1/images/edits');
      expect(upstream.calls[0]?.headers['content-type']).toContain('multipart/form-data');
      const sent = Buffer.from(upstream.calls[0]?.body ?? '', 'latin1');
      expect(sent.equals(Buffer.from(raw, 'latin1'))).toBe(true);
    });

    test('non-JSON video/audio bodies resolve the single configured upstream without a model', async () => {
      const upstream = fakeUpstream(() => new Response('{"id":"job"}'));
      const { configPath, token } = setup({ upstreams: PASSTHROUGH_UPSTREAM(upstream.base) });
      const bytes = '\u0001\u0002MP3DATA';
      const res = await new Promise<Response>((resolve) =>
        resolve(
          createProxyHandler({ configPath, runtime })(
            new Request('http://127.0.0.1:7410/openai/v1/audio/transcriptions', {
              method: 'POST',
              headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/mpeg' },
              body: Buffer.from(bytes, 'latin1'),
            }),
          ),
        ),
      );
      expect(res.status).toBe(200);
      expect(upstream.calls[0]?.path).toBe('/v1/audio/transcriptions');
      expect(Buffer.from(upstream.calls[0]?.body ?? '', 'latin1').equals(Buffer.from(bytes, 'latin1'))).toBe(true);
    });

    test('multiple upstreams and no model: the first configured upstream serves the route', async () => {
      const upstream = fakeUpstream(() => new Response('{"id":"job"}'));
      const { configPath, token } = setup(MULTIPLE_UPSTREAMS(upstream.base));
      const res = await new Promise<Response>((resolve) =>
        resolve(
          createProxyHandler({ configPath, runtime })(
            new Request('http://127.0.0.1:7410/openai/v1/audio/transcriptions', {
              method: 'POST',
              headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/mpeg' },
              body: 'AUDIOBYTES',
            }),
          ),
        ),
      );
      expect(res.status).toBe(200);
      expect(upstream.calls.length).toBe(1);
      expect(upstream.calls[0]?.headers.authorization).toBe('Bearer sk-local');
    });

    test('client with no upstreams and no model: 400 names the provider selection mechanics', async () => {
      const upstream = fakeUpstream(() => new Response('{}'));
      const { configPath, token } = setup({
        clients: {
          test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), scopes: ['proxy'] },
        },
        upstreams: {
          'opencode-free': {
            type: 'openai-compatible',
            base_url: `${upstream.base}/v1`,
            api_key: 'sk-local',
            enabled: true,
          },
        },
      });
      const res = await new Promise<Response>((resolve) =>
        resolve(
          createProxyHandler({ configPath, runtime })(
            new Request('http://127.0.0.1:7410/openai/v1/audio/transcriptions', {
              method: 'POST',
              headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/mpeg' },
              body: 'AUDIOBYTES',
            }),
          ),
        ),
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string; hint?: string };
      expect(body.error).toBe('This route needs a provider selection');
      expect(upstream.calls.length).toBe(0);
    });

    test('?model=<provider>:<model> selects the upstream on a binary route', async () => {
      const upstream = fakeUpstream(() => new Response('{"id":"job"}'));
      const { configPath, token } = setup(MULTIPLE_UPSTREAMS(upstream.base));
      const res = await new Promise<Response>((resolve) =>
        resolve(
          createProxyHandler({ configPath, runtime })(
            new Request('http://127.0.0.1:7410/openai/v1/audio/transcriptions?model=opencode-free-b:whisper-1', {
              method: 'POST',
              headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/mpeg' },
              body: 'AUDIOBYTES',
            }),
          ),
        ),
      );
      expect(res.status).toBe(200);
      expect(upstream.calls.length).toBe(1);
      expect(upstream.calls[0]?.headers.authorization).toBe('Bearer sk-local-b');
    });

    test('a translating chat request that loses fields leaves an audit trail', async () => {
      const upstream = fakeUpstream(
        () =>
          new Response(
            JSON.stringify({
              id: 'x',
              object: 'chat.completion',
              created: 1,
              model: 'm',
              choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
            }),
            { headers: { 'content-type': 'application/json' } },
          ),
      );
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-drop-audit-'));
      dirs.push(home);
      const previousHome = process.env.OCPROXY_HOME;
      process.env.OCPROXY_HOME = home;
      try {
        // Only openai passed: an Anthropic-speaking client converts, so
        // anthropic-only fields land in `dropped`.
        const { configPath, token } = setup({
          upstreams: {
            'opencode-free': {
              type: 'openai-compatible',
              base_url: `${upstream.base}/v1`,
              api_key: 'sk-local',
              enabled: true,
              formats: [{ type: 'openai', probe: 'passed' }],
            },
          },
        });
        const res = await chat(
          createProxyHandler({ configPath, runtime }),
          'http://127.0.0.1:7410/anthropic/v1/messages',
          token,
          {
            model: 'opencode-free:m',
            max_tokens: 16,
            top_k: 5,
            metadata: { user_id: 'u' },
            messages: [{ role: 'user', content: 'hi' }],
          },
        );
        expect(res.status).toBe(200);
        // Audit JSONL carries a bounded drop list.
        const auditLines = fs.readFileSync(path.join(home, 'logs', 'proxy.jsonl'), 'utf8');
        const entries = auditLines
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { event?: string; upstream?: string; detail?: string })
          .filter((e) => e.event === 'translation');
        expect(entries.length).toBe(1);
        expect(entries[0]?.upstream).toBe('opencode-free');
        expect(entries[0]?.detail).toContain('top_k');
      } finally {
        if (previousHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
        else process.env.OCPROXY_HOME = previousHome;
      }
    });

    test('unknown JSON path without a model: upstream from a single configured upstream still resolves', async () => {
      const upstream = fakeUpstream(() => new Response('{"ok":true}'));
      const { configPath, token } = setup({ upstreams: PASSTHROUGH_UPSTREAM(upstream.base) });
      const body = '{"custom_field":{"nested":[1,2,3]}}';
      const res = await chat(
        createProxyHandler({ configPath, runtime }),
        'http://127.0.0.1:7410/openai/v1/some-future-endpoint',
        token,
        body,
      );
      expect(res.status).toBe(200);
      expect(upstream.calls[0]?.path).toBe('/v1/some-future-endpoint');
      expect(upstream.calls[0]?.body).toBe(body);
    });
  });

  test('native multi-format: a passed Anthropic format passes through untouched', async () => {
    const upstream = fakeUpstream(() => new Response('{}', { headers: { 'content-type': 'application/json' } }));
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['compat'], scopes: ['proxy'] },
      },
      upstreams: {
        compat: {
          type: 'openai-compatible',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-local',
          enabled: true,
          formats: [{ type: 'anthropic', probe: 'passed' }],
        },
      },
    });
    const res = await chat(createProxyHandler({ configPath, runtime }), 'http://127.0.0.1:7410/v1/messages', token, {
      model: 'compat:test-model',
      max_tokens: 8,
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(res.status).toBe(200);
    expect(upstream.calls.length).toBe(1);
    expect(upstream.calls[0]?.path).toBe('/v1/messages');
    expect(JSON.parse(upstream.calls[0]?.body ?? '{}').max_tokens).toBe(8);
  });

  test('per-format base_url follows the conversion target wire', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            id: 'x',
            object: 'chat.completion',
            created: 1,
            model: 'm',
            choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['compat'], scopes: ['proxy'] },
      },
      upstreams: {
        compat: {
          type: 'openai',
          base_url: 'http://127.0.0.1:1/v1',
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed', base_url: `${upstream.base}/v1` }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/anthropic/v1/messages',
      token,
      { model: 'compat:m', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls).toHaveLength(1);
    expect(upstream.calls[0]?.path).toBe('/v1/chat/completions');
  });

  test('Anthropic tool_result-only turn translates to valid OpenAI history', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            id: 'x',
            object: 'chat.completion',
            created: 1,
            model: 'm',
            choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['compat'], scopes: ['proxy'] },
      },
      upstreams: {
        compat: {
          type: 'openai',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/anthropic/v1/messages',
      token,
      {
        model: 'compat:m',
        max_tokens: 16,
        messages: [
          { role: 'user', content: 'weather?' },
          { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: {} }] },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'sunny' }] },
        ],
      },
    );
    expect(res.status).toBe(200);
    const forwarded = JSON.parse(upstream.calls[0]?.body ?? '{}') as {
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(forwarded.messages.some((message) => message.content === '')).toBe(false);
    expect(forwarded.messages.some((message) => Array.isArray(message.content) && message.content.length === 0)).toBe(
      false,
    );
    expect(forwarded.messages.find((message) => message.role === 'assistant')?.content).toBeNull();
    expect(forwarded.messages.filter((message) => message.role === 'user')).toHaveLength(1);
  });

  test('no passed formats: translation is refused with an actionable probe hint', async () => {
    const upstream = fakeUpstream(() => new Response('{}', { headers: { 'content-type': 'application/json' } }));
    const { configPath, token } = setup({
      upstreams: {
        'opencode-free': {
          type: 'opencode-free',
          base_url: `${upstream.base}/v1`,
          enabled: true,
          formats: [{ type: 'openai', probe: 'failed' }],
        },
      },
    });
    const res = await chat(createProxyHandler({ configPath, runtime }), 'http://127.0.0.1:7410/v1/messages', token, {
      model: 'opencode-free:test-model',
      max_tokens: 8,
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('no usable provider format');
    expect(String(body.hint)).toContain('ocproxy provider probe');
    expect(upstream.calls.length).toBe(0);
  });

  test('two passed formats convert a third client format to the native wire', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            id: 'x',
            object: 'chat.completion',
            created: 1,
            model: 'm',
            choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['compat'], scopes: ['proxy'] },
      },
      upstreams: {
        compat: {
          type: 'openai-compatible',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [
            { type: 'openai', probe: 'passed' },
            { type: 'anthropic', probe: 'passed' },
          ],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/gemini/v1beta/models/m:generateContent',
      token,
      { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls[0]?.path).toBe('/v1/chat/completions');
    const body = (await res.json()) as { candidates: Array<{ content: { parts: Array<{ text: string }> } }> };
    expect(body.candidates[0]?.content.parts[0]?.text).toBe('pong');
  });

  test('max_output_tokens caps Anthropic max_tokens and Gemini maxOutputTokens', async () => {
    const anthropic = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            id: 'msg',
            type: 'message',
            role: 'assistant',
            content: [{ type: 'text', text: 'ok' }],
            model: 'm',
            stop_reason: 'end_turn',
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const gemini = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] }, finishReason: 'STOP' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      rules: [{ id: 'cap', match: {}, action: 'limit', limit: { max_output_tokens: 8 } }],
      clients: {
        test: {
          token_hash: runtime.crypto.sha256('ocp_it_token_123'),
          upstreams: ['anth', 'gem'],
          scopes: ['proxy'],
        },
      },
      upstreams: {
        anth: {
          type: 'anthropic',
          base_url: `${anthropic.base}/v1`,
          api_key: 'sk-anth',
          enabled: true,
          formats: [{ type: 'anthropic', probe: 'passed' }],
        },
        gem: {
          type: 'google',
          base_url: `${gemini.base}/v1beta`,
          api_key: 'sk-gem',
          enabled: true,
          formats: [{ type: 'gemini', probe: 'passed' }],
        },
      },
    });
    const handler = createProxyHandler({ configPath, runtime });
    const anth = await chat(handler, 'http://127.0.0.1:7410/v1/messages', token, {
      model: 'anth:m',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(anth.status).toBe(200);
    const anthBody = JSON.parse(anthropic.calls[0]?.body ?? '{}');
    expect(anthBody.max_tokens).toBe(8);
    expect(anthBody.max_completion_tokens).toBeUndefined();
    const gem = await chat(handler, 'http://127.0.0.1:7410/gemini/v1beta/models/gem:m:generateContent', token, {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      generationConfig: { maxOutputTokens: 64 },
    });
    expect(gem.status).toBe(200);
    const gemBody = JSON.parse(gemini.calls[0]?.body ?? '{}');
    expect(gemBody.generationConfig?.maxOutputTokens).toBe(8);
    expect(gemBody.max_completion_tokens).toBeUndefined();
  });

  test('context trimming shrinks an over-budget Gemini contents list', async () => {
    const long = 'lorem ipsum dolor sit amet '.repeat(40);
    const gemini = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] }, finishReason: 'STOP' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      context: { enabled: true, strategy: 'trim-oldest', max_tokens: 120 },
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['gem'], scopes: ['proxy'] },
      },
      upstreams: {
        gem: {
          type: 'google',
          base_url: `${gemini.base}/v1beta`,
          api_key: 'sk-gem',
          enabled: true,
          formats: [{ type: 'gemini', probe: 'passed' }],
        },
      },
    });
    const contents = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'model',
      parts: [{ text: `${i}: ${long}` }],
    }));
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/gemini/v1beta/models/m:generateContent',
      token,
      { contents },
    );
    expect(res.status).toBe(200);
    const forwarded = JSON.parse(gemini.calls[0]?.body ?? '{}').contents as unknown[];
    expect(forwarded.length).toBeLessThan(contents.length);
  });

  test('undeclared formats pass the adapter native wire', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            id: 'x',
            object: 'chat.completion',
            created: 1,
            model: 'm',
            choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      upstreams: {
        local: {
          type: 'openai-compatible',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-local',
          enabled: true,
        },
      },
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['local'], scopes: ['proxy'] },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/v1/chat/completions',
      token,
      {
        model: 'local:m',
        messages: [{ role: 'user', content: 'hi' }],
      },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls.length).toBe(1);
    expect(upstream.calls[0]?.path).toBe('/v1/chat/completions');
  });

  test('header hygiene: client credential headers never reach an Anthropic upstream', async () => {
    const upstream = fakeUpstream(() => new Response('{}', { headers: { 'content-type': 'application/json' } }));
    const { configPath, token } = setup({
      upstreams: {
        anthropic: {
          type: 'anthropic',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-upstream-key',
          enabled: true,
          formats: [{ type: 'anthropic', probe: 'passed' }],
        },
      },
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['anthropic'], scopes: ['proxy'] },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/anthropic/v1/messages',
      token,
      { model: 'anthropic:claude-test', messages: [{ role: 'user', content: 'hi' }], max_tokens: 8 },
      { 'x-api-key': token, cookie: 'ocproxy_session=dashboard-session' },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls.length).toBe(1);
    const headers = upstream.calls[0]?.headers ?? {};
    expect(headers.authorization).toBeUndefined();
    expect(headers['x-api-key']).toBe('sk-upstream-key');
    expect(headers['x-goog-api-key']).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
    expect(headers['anthropic-version']).toBe('2023-06-01');
  });

  test('wire routing: /v1/messages is anthropic and a non-Anthropic wire returns a mismatch', async () => {
    const upstream = fakeUpstream(() => new Response('{}', { headers: { 'content-type': 'application/json' } }));
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
      free_lane: { harness_prompt: true },
    });
    const res = await chat(createProxyHandler({ configPath, runtime }), 'http://127.0.0.1:7410/v1/messages', token, {
      model: 'opencode-free:test-model',
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 8,
    });
    expect(res.status).toBe(200);
    expect(upstream.calls.length).toBe(1);
    expect(upstream.calls[0]?.path).toBe('/v1/chat/completions');
    const forwarded = JSON.parse(upstream.calls[0]?.body ?? '{}');
    expect(Array.isArray(forwarded.messages)).toBe(true);
    expect(forwarded.max_completion_tokens).toBe(8);
    expect(String(forwarded.messages[0]?.content ?? '')).toContain('# Your Model');
    expect(res.headers.get('content-type') ?? '').toContain('application/json');
    const clientBody = (await res.json()) as { type?: string; content?: unknown };
    expect(clientBody.type).toBe('message');
  });
});

describe('Gemini client auth variants', () => {
  for (const variant of ['bearer', 'x-goog-api-key', 'query'] as const) {
    test(`/gemini/v1beta authenticates via ${variant}`, async () => {
      const upstream = fakeUpstream(
        () =>
          new Response(
            JSON.stringify({
              candidates: [{ content: { role: 'model', parts: [{ text: 'pong' }] }, finishReason: 'STOP' }],
            }),
            { headers: { 'content-type': 'application/json' } },
          ),
      );
      const { configPath, token } = setup({
        clients: {
          test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['g'], scopes: ['proxy'] },
        },
        upstreams: {
          g: {
            type: 'google',
            base_url: upstream.base,
            api_key: 'sk-upstream',
            enabled: true,
            formats: [{ type: 'gemini', probe: 'passed' }],
          },
        },
      });
      const base = 'http://127.0.0.1:7410/gemini/v1beta/models/gemini-2.5-flash:generateContent';
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      let url = base;
      if (variant === 'bearer') headers.authorization = `Bearer ${token}`;
      else if (variant === 'x-goog-api-key') headers['x-goog-api-key'] = token;
      else url = `${base}?key=${token}`;
      const res = await chat(
        createProxyHandler({ configPath, runtime }),
        url,
        token,
        {
          contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
        },
        headers,
      );
      expect(res.status).toBe(200);
      expect(upstream.calls.length).toBe(1);
      expect(upstream.calls[0]?.headers['x-goog-api-key']).toBe('sk-upstream');
      expect(upstream.calls[0]?.search ?? '').not.toContain('key=');
    });
  }
});

describe('streaming mock upstream: client-format SSE out (Bug D)', () => {
  const openaiSse = [
    'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"he"},"finish_reason":null}]}',
    'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"llo"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}',
    'data: [DONE]',
    '',
  ].join('\n');
  const anthropicSse = [
    'event: message_start',
    'data: {"type":"message_start","message":{"id":"m1","type":"message","role":"assistant","content":[],"model":"m","stop_reason":null,"usage":{"input_tokens":3,"output_tokens":0}}}',
    '',
    'event: content_block_delta',
    'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"he"}}',
    '',
    'event: content_block_delta',
    'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"llo"}}',
    '',
    'event: message_delta',
    'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}}',
    '',
    'event: message_stop',
    'data: {"type":"message_stop"}',
    '',
  ].join('\n');
  const geminiSse = [
    'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"he"}]}}]}',
    'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"llo"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":2}}',
    '',
  ].join('\n');

  function streamingUpstream(format: 'openai' | 'anthropic' | 'gemini') {
    const body = format === 'openai' ? openaiSse : format === 'anthropic' ? anthropicSse : geminiSse;
    return fakeUpstream(() => new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
  }

  const cases: Array<{
    name: string;
    client: 'openai' | 'anthropic' | 'gemini';
    upstream: 'openai' | 'anthropic' | 'gemini';
    path: string;
    body: Record<string, unknown>;
  }> = [
    {
      name: 'Anthropic client → OpenAI-compatible upstream SSE',
      client: 'anthropic',
      upstream: 'openai',
      path: 'http://127.0.0.1:7410/anthropic/v1/messages',
      body: { model: 'mock:test-model', messages: [{ role: 'user', content: 'hi' }], max_tokens: 16, stream: true },
    },
    {
      name: 'OpenAI client → Gemini upstream SSE',
      client: 'openai',
      upstream: 'gemini',
      path: 'http://127.0.0.1:7410/openai/v1/chat/completions',
      body: { model: 'mock:test-model', messages: [{ role: 'user', content: 'hi' }], stream: true },
    },
    {
      name: 'Gemini client → Anthropic upstream SSE',
      client: 'gemini',
      upstream: 'anthropic',
      path: 'http://127.0.0.1:7410/gemini/v1beta/models/mock/test-model:streamGenerateContent',
      body: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
    },
  ];

  for (const tc of cases) {
    test(tc.name, async () => {
      const upstream = streamingUpstream(tc.upstream);
      const realType = tc.upstream === 'openai' ? 'openai' : tc.upstream === 'anthropic' ? 'anthropic' : 'google';
      const baseUrl = tc.upstream === 'gemini' ? `${upstream.base}/v1beta` : `${upstream.base}/v1`;
      const { configPath, token } = setup({
        clients: {
          test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['mock'], scopes: ['proxy'] },
        },
        upstreams: {
          mock: {
            type: realType,
            base_url: baseUrl,
            api_key: 'sk-upstream',
            enabled: true,
            formats: [{ type: tc.upstream, probe: 'passed' }],
          },
        },
      });
      const res = await chat(createProxyHandler({ configPath, runtime }), tc.path, token, tc.body);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      const sse = await res.text();
      expect(sse).toContain('data:');
      expect(sse).toContain('he');
      expect(sse).toContain('llo');
      expect(upstream.calls.length).toBe(1);
      const call = upstream.calls[0];
      if (!call) throw new Error('missing upstream call');
      const forwarded = JSON.parse(call.body || '{}') as Record<string, unknown>;
      if (tc.upstream === 'openai') {
        expect(call.path).toBe('/v1/chat/completions');
        expect(call.headers.authorization).toBe('Bearer sk-upstream');
        expect(call.headers['x-api-key']).toBeUndefined();
        expect(forwarded.model).toBe('test-model');
        expect(forwarded.max_tokens).toBe(16);
        expect(forwarded.stream).toBe(true);
        expect(forwarded.messages).toEqual([{ role: 'user', content: 'hi' }]);
      } else if (tc.upstream === 'gemini') {
        expect(call.path).toBe('/v1beta/models/test-model:streamGenerateContent');
        expect(call.search).toBe('?alt=sse');
        expect(call.headers['x-goog-api-key']).toBe('sk-upstream');
        expect(call.headers.authorization).toBeUndefined();
        expect(forwarded.model).toBeUndefined();
        expect(forwarded.contents).toEqual([{ role: 'user', parts: [{ text: 'hi' }] }]);
      } else {
        expect(call.path).toBe('/v1/messages');
        expect(call.headers['x-api-key']).toBe('sk-upstream');
        expect(call.headers['anthropic-version']).toBe('2023-06-01');
        expect(call.headers.authorization).toBeUndefined();
        expect(forwarded.model).toBe('test-model');
        expect(forwarded.stream).toBe(true);
        expect(forwarded.messages).toEqual([{ role: 'user', content: 'hi' }]);
      }
    });
  }

  test('translated stream emits the first delta before the provider finishes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const encoder = new TextEncoder();
    const upstream = fakeUpstream(
      () =>
        new Response(
          new ReadableStream({
            async start(controller) {
              controller.enqueue(
                encoder.encode(
                  'data: {"id":"x","object":"chat.completion.chunk","model":"m","choices":[{"index":0,"delta":{"role":"assistant"}}]}\n\n',
                ),
              );
              controller.enqueue(
                encoder.encode(
                  'data: {"id":"x","object":"chat.completion.chunk","model":"m","choices":[{"index":0,"delta":{"content":"he"}}]}\n\n',
                ),
              );
              await gate;
              controller.enqueue(
                encoder.encode(
                  'data: {"id":"x","object":"chat.completion.chunk","model":"m","choices":[{"index":0,"delta":{"content":"llo"},"finish_reason":"stop"}]}\n\n',
                ),
              );
              controller.enqueue(encoder.encode('data: [DONE]\n\n'));
              controller.close();
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['mock'], scopes: ['proxy'] },
      },
      upstreams: {
        mock: {
          type: 'openai-compatible',
          base_url: upstream.base,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/anthropic/v1/messages',
      token,
      { model: 'mock:test-model', messages: [{ role: 'user', content: 'hi' }], max_tokens: 16, stream: true },
    );
    expect(res.status).toBe(200);
    if (!res.body) throw new Error('missing translated stream body');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let seen = '';
    const deadline = Date.now() + 1500;
    while (!seen.includes('he') && Date.now() < deadline) {
      const chunk = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value: undefined }>((resolve) =>
          setTimeout(() => resolve({ done: true, value: undefined }), 200),
        ),
      ]);
      if (chunk.value) seen += decoder.decode(chunk.value, { stream: true });
      if (chunk.done && !chunk.value) break;
    }
    expect(seen).toContain('he');
    expect(seen).not.toContain('llo');
    release();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      seen += decoder.decode(chunk.value, { stream: true });
    }
    expect(seen).toContain('llo');
  });

  test('translated provider errors are recorded in the inspector', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(JSON.stringify({ error: { message: 'slow down', type: 'rate_limit_error' } }), {
          status: 429,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const { configPath, token } = setup({
      storage: { inspector: { enabled: true } },
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['mock'], scopes: ['proxy'] },
      },
      upstreams: {
        mock: {
          type: 'openai-compatible',
          base_url: upstream.base,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/anthropic/v1/messages',
      token,
      { model: 'mock:test-model', messages: [{ role: 'user', content: 'hi' }], max_tokens: 16 },
    );
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error?: { message?: string } };
    expect(body.error?.message).toBe('slow down');
    const trace = readTraces(runtime, 20)
      .reverse()
      .find((row) => row.path === '/anthropic/v1/messages' && row.status === 429);
    expect(trace?.response_body).toContain('slow down');
    expect(trace?.upstream).toBe('mock');
  });

  test('streamed inspector Total is recorded when the body ends', async () => {
    const encoder = new TextEncoder();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const upstream = fakeUpstream(
      () =>
        new Response(
          new ReadableStream({
            async start(controller) {
              controller.enqueue(
                encoder.encode(
                  'data: {"id":"x","object":"chat.completion.chunk","model":"m","choices":[{"index":0,"delta":{"content":"he"}}]}\n\n',
                ),
              );
              await gate;
              controller.enqueue(
                encoder.encode(
                  'data: {"id":"x","object":"chat.completion.chunk","model":"m","choices":[{"index":0,"delta":{"content":"llo"},"finish_reason":"stop"}]}\n\n',
                ),
              );
              controller.enqueue(encoder.encode('data: [DONE]\n\n'));
              controller.close();
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const { configPath, token } = setup({
      storage: { inspector: { enabled: true } },
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['mock'], scopes: ['proxy'] },
      },
      upstreams: {
        mock: {
          type: 'openai-compatible',
          base_url: upstream.base,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const seen = new Set(readTraces(runtime, 200).map((row) => row.id));
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      { model: 'mock:test-model', messages: [{ role: 'user', content: 'hi' }], stream: true },
    );
    expect(res.status).toBe(200);
    if (!res.body) throw new Error('missing stream body');
    const reader = res.body.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    await Bun.sleep(80);
    release();
    while (!(await reader.read()).done) {
      /* drain */
    }
    const deadline = Date.now() + 1500;
    const newest = () =>
      readTraces(runtime, 200)
        .reverse()
        .find((row) => !seen.has(row.id) && row.path === '/openai/v1/chat/completions' && row.streaming === true);
    let trace = newest();
    while (!trace && Date.now() < deadline) {
      await Bun.sleep(20);
      trace = newest();
    }
    expect(trace?.ttfb_ms).toBeGreaterThanOrEqual(0);
    expect(trace?.latency_ms).toBeGreaterThanOrEqual((trace?.ttfb_ms ?? 0) + 50);
  });

  test('a new home records usage and writes no inspector traces until capture is enabled', async () => {
    const upstream = fakeUpstream(() =>
      Response.json({
        id: 'x',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }],
      }),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['mock'], scopes: ['proxy'] },
      },
      upstreams: {
        mock: {
          type: 'openai-compatible',
          base_url: upstream.base,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const paths = resolvePathSet(runtime);
    const usageBefore = readUsage(runtime, paths, 7 * 86_400_000).totals.requests;
    const before = new Set(readTraces(runtime, 200).map((row) => row.id));
    const handler = createProxyHandler({ configPath, runtime });
    const res = await chat(handler, 'http://127.0.0.1:7410/openai/v1/chat/completions', token, {
      model: 'mock:test-model',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ choices: [{ message: { content: 'hi' } }] });
    expect(readTraces(runtime, 200).filter((row) => !before.has(row.id))).toEqual([]);
    const usageAfter = readUsage(runtime, paths, 7 * 86_400_000);
    expect(usageAfter.totals.requests).toBe(usageBefore + 1);
    expect(usageAfter.byUpstream.mock?.requests).toBeGreaterThan(0);

    const stored = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    stored.storage = { inspector: { enabled: true } };
    fs.writeFileSync(configPath, `${JSON.stringify(stored)}\n`, { mode: 0o600 });
    const enabled = await chat(handler, 'http://127.0.0.1:7410/openai/v1/chat/completions', token, {
      model: 'mock:test-model',
      messages: [{ role: 'user', content: 'hi again' }],
    });
    expect(enabled.status).toBe(200);
    await enabled.arrayBuffer();
    const deadline = Date.now() + 1500;
    const added = () => readTraces(runtime, 200).filter((row) => !before.has(row.id));
    while (added().length === 0 && Date.now() < deadline) await Bun.sleep(20);
    expect(added()).toHaveLength(1);
    expect(added()[0]?.prompt).toContain('hi again');
  });
});

describe('security: Gemini URL model policy enforcement', () => {
  test('allowed_models/denied_models apply to URL-carried Gemini models', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: 'pong' }] }, finishReason: 'STOP' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: {
          token_hash: runtime.crypto.sha256('ocp_it_token_123'),
          upstreams: ['g'],
          scopes: ['proxy'],
          allowed_models: ['gemini-2.5-flash'],
          denied_models: ['gemini-2.5-pro'],
        },
      },
      upstreams: {
        g: {
          type: 'google',
          base_url: upstream.base,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'gemini', probe: 'passed' }],
        },
      },
    });
    const handler = createProxyHandler({ configPath, runtime });
    const base = 'http://127.0.0.1:7410/gemini/v1beta/models/';
    const body = { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] };
    const allowed = await chat(handler, `${base}gemini-2.5-flash:generateContent`, token, body);
    expect(allowed.status).toBe(200);
    const denied = await chat(handler, `${base}gemini-2.5-pro:generateContent`, token, body);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: 'Model not allowed for this token', model: 'gemini-2.5-pro' });
    const notAllowed = await chat(handler, `${base}gemini-1.5-pro:generateContent`, token, body);
    expect(notAllowed.status).toBe(403);

    const spoofed = await chat(handler, `${base}gemini-2.5-pro:generateContent`, token, {
      ...body,
      model: 'gemini-2.5-flash',
    });
    expect(spoofed.status).toBe(403);

    const aliased = await chat(handler, `${base}g/gemini-2.5-pro:generateContent`, token, body);
    expect(aliased.status).toBe(403);
    const dashed = await chat(handler, `${base}g-gemini-2.5-pro:generateContent`, token, body);
    expect(dashed.status).toBe(403);

    const raw = await handler(
      new Request(`${base}gemini-2.5-pro:generateContent`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'text/plain' },
        body: 'ping',
      }),
    );
    expect(raw.status).toBe(403);
    expect(upstream.calls.length).toBe(1);
  });
});

describe('cross-format URL and auth', () => {
  test('OpenAI to Gemini on a compatible provider uses the request model and Gemini auth', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: 'pong' }] }, finishReason: 'STOP' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['compat'], scopes: ['proxy'] },
      },
      upstreams: {
        compat: {
          type: 'openai-compatible',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'gemini', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/v1/chat/completions?alt=sse',
      token,
      { model: 'compat:real-model', messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls[0]?.path).toBe('/v1/models/real-model:generateContent');
    expect(upstream.calls[0]?.search ?? '').not.toContain('alt=sse');
    expect(upstream.calls[0]?.headers.authorization).toBeUndefined();
    expect(upstream.calls[0]?.headers['x-goog-api-key']).toBe('sk-upstream');
    const geminiBody = JSON.parse(upstream.calls[0]?.body ?? '{}') as Record<string, unknown>;
    expect(geminiBody.model).toBeUndefined();
    expect(geminiBody.contents).toEqual([{ role: 'user', parts: [{ text: 'hi' }] }]);
  });

  test('OpenAI to Anthropic on a compatible provider sends Anthropic auth', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            id: 'm1',
            type: 'message',
            role: 'assistant',
            content: [{ type: 'text', text: 'pong' }],
            model: 'real-model',
            stop_reason: 'end_turn',
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['compat'], scopes: ['proxy'] },
      },
      upstreams: {
        compat: {
          type: 'openai-compatible',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'anthropic', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/v1/chat/completions',
      token,
      { model: 'compat:real-model', messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls[0]?.path).toBe('/v1/messages');
    expect(upstream.calls[0]?.headers['anthropic-version']).toBe('2023-06-01');
    expect(upstream.calls[0]?.headers['x-api-key']).toBe('sk-upstream');
    expect(upstream.calls[0]?.headers.authorization).toBeUndefined();
    const anthropicBody = JSON.parse(upstream.calls[0]?.body ?? '{}') as Record<string, unknown>;
    expect(anthropicBody.model).toBe('real-model');
    expect(anthropicBody.messages).toEqual([{ role: 'user', content: 'hi' }]);
    expect(anthropicBody.max_tokens).toBe(8192);
  });

  test('streaming OpenAI on an Anthropic provider does not add ?stream=1', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          [
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"hi"},"finish_reason":"stop"}]}',
            'data: [DONE]',
            '',
          ].join('\n'),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['anthropic'], scopes: ['proxy'] },
      },
      upstreams: {
        anthropic: {
          type: 'anthropic',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/v1/chat/completions',
      token,
      { model: 'anthropic:m', messages: [{ role: 'user', content: 'hi' }], stream: true },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls[0]?.path).toBe('/v1/chat/completions');
    expect(upstream.calls[0]?.search ?? '').toBe('');
    expect(upstream.calls[0]?.headers.authorization).toBe('Bearer sk-upstream');
  });

  test('native Anthropic count_tokens keeps its path on a non-Anthropic type', async () => {
    const upstream = fakeUpstream(
      () => new Response(JSON.stringify({ input_tokens: 3 }), { headers: { 'content-type': 'application/json' } }),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['compat'], scopes: ['proxy'] },
      },
      upstreams: {
        compat: {
          type: 'openai-compatible',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'anthropic', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/v1/messages/count_tokens',
      token,
      { model: 'compat:real-model', messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls[0]?.path).toBe('/v1/messages/count_tokens');
  });
});

describe('Gemini URL model prefixes', () => {
  test('native Gemini strips a provider prefix from the forwarded URL model', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: 'pong' }] }, finishReason: 'STOP' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['g'], scopes: ['proxy'] },
      },
      upstreams: {
        g: {
          type: 'google',
          base_url: `${upstream.base}/v1beta`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'gemini', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/gemini/v1beta/models/g:m1:generateContent',
      token,
      { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls[0]?.path).toBe('/v1beta/models/m1:generateContent');
  });

  test('Gemini to Anthropic uses the stripped model and does not send a Gemini model field', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            id: 'm1',
            type: 'message',
            role: 'assistant',
            content: [{ type: 'text', text: 'pong' }],
            model: 'm1',
            stop_reason: 'end_turn',
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['g'], scopes: ['proxy'] },
      },
      upstreams: {
        g: {
          type: 'openai-compatible',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'anthropic', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/gemini/v1beta/models/g:m1:generateContent',
      token,
      { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] },
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(upstream.calls[0]?.body ?? '{}').model).toBe('m1');
  });

  test('OpenAI to Gemini does not put model in the converted body', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: 'pong' }] }, finishReason: 'STOP' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['g'], scopes: ['proxy'] },
      },
      upstreams: {
        g: {
          type: 'google',
          base_url: `${upstream.base}/v1beta`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'gemini', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/v1/chat/completions',
      token,
      { model: 'g:m1', messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(res.status).toBe(200);
    expect(upstream.calls[0]?.path).toBe('/v1beta/models/m1:generateContent');
    expect(JSON.parse(upstream.calls[0]?.body ?? '{}').model).toBeUndefined();
  });
});

describe('Gemini stream chunks', () => {
  test('a three-chunk OpenAI stream reaches a Gemini client with every candidate', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          [
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"one"},"finish_reason":null}]}',
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"two"},"finish_reason":null}]}',
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"three"},"finish_reason":"stop"}]}',
            'data: [DONE]',
            '',
          ].join('\n'),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['mock'], scopes: ['proxy'] },
      },
      upstreams: {
        mock: {
          type: 'openai-compatible',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-upstream',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/gemini/v1beta/models/mock:m:streamGenerateContent',
      token,
      { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
    );
    expect(res.status).toBe(200);
    const sse = await res.text();
    const chunks = sse
      .trim()
      .split('\n\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line.replace(/^data: /, '')));
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.every((chunk) => Array.isArray(chunk.candidates))).toBe(true);
    expect(
      chunks.map((chunk) => chunk.candidates[0].content.parts.map((part: { text?: string }) => part.text).join('')),
    ).toEqual(expect.arrayContaining(['one', 'two', 'three']));
  });
});

describe('Gemini model catalogs', () => {
  test('a google provider lists Gemini models and can be matched by model name', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-gemini-catalog-'));
    dirs.push(home);
    const previousHome = process.env.OCPROXY_HOME;
    process.env.OCPROXY_HOME = home;
    try {
      const google = fakeUpstream((req) => {
        const url = new URL(req.url);
        if (url.pathname.endsWith('/models')) {
          return Response.json({ models: [{ name: 'models/gemini-2.5-flash' }] });
        }
        return Response.json({
          candidates: [{ content: { role: 'model', parts: [{ text: 'pong' }] }, finishReason: 'STOP' }],
        });
      });
      const other = fakeUpstream((req) => {
        const url = new URL(req.url);
        if (url.pathname.endsWith('/models')) return Response.json({ data: [{ id: 'other-model' }] });
        return Response.json({
          id: 'x',
          object: 'chat.completion',
          created: 1,
          model: 'other-model',
          choices: [{ index: 0, message: { role: 'assistant', content: 'nope' }, finish_reason: 'stop' }],
        });
      });
      const cacheDir = path.join(home, 'cache', 'models');
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(path.join(cacheDir, 'g.json'), JSON.stringify(['stale-gemini']));
      const { configPath, token } = setup({
        clients: {
          test: {
            token_hash: runtime.crypto.sha256('ocp_it_token_123'),
            upstreams: ['g', 'other'],
            scopes: ['proxy'],
          },
        },
        upstreams: {
          g: {
            type: 'google',
            base_url: `${google.base}/v1beta`,
            api_key: 'sk-upstream',
            enabled: true,
            formats: [{ type: 'gemini', probe: 'passed' }],
          },
          other: {
            type: 'openai-compatible',
            base_url: `${other.base}/v1`,
            api_key: 'sk-other',
            enabled: true,
          },
        },
      });
      const handler = createProxyHandler({ configPath, runtime });
      const listed = await handler(
        new Request('http://127.0.0.1:7410/v1/models', { headers: { authorization: `Bearer ${token}` } }),
      );
      expect(listed.status).toBe(200);
      const models = (await listed.json()) as { data: Array<{ id: string }> };
      expect(models.data.map((row) => row.id)).toContain('gemini-2.5-flash');
      const routed = await chat(
        handler,
        'http://127.0.0.1:7410/gemini/v1beta/models/gemini-2.5-flash:generateContent',
        token,
        { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
      );
      expect(routed.status).toBe(200);
      expect(google.calls.some((call) => call.path.includes('gemini-2.5-flash:generateContent'))).toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(cacheDir, 'g.json'), 'utf8')).ids).toEqual(['gemini-2.5-flash']);
    } finally {
      if (previousHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
      else process.env.OCPROXY_HOME = previousHome;
    }
  });
});

describe('failover settings', () => {
  const chatOk = {
    id: 'x',
    object: 'chat.completion',
    created: 1,
    model: 'm',
    choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
  };

  function pair() {
    const primary = fakeUpstream(() => new Response('nope', { status: 500 }));
    const backup = fakeUpstream(() => Response.json(chatOk));
    return { primary, backup };
  }

  test('failover.enabled false does not walk to the next provider', async () => {
    const { primary, backup } = pair();
    const { configPath, token } = setup({
      failover: { enabled: false, max_retries: 3 },
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['a', 'b'], scopes: ['proxy'] },
      },
      upstreams: {
        a: { type: 'openai-compatible', base_url: `${primary.base}/v1`, api_key: 'sk-a', enabled: true },
        b: { type: 'openai-compatible', base_url: `${backup.base}/v1`, api_key: 'sk-b', enabled: true },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/v1/chat/completions',
      token,
      {
        model: 'a:m',
        messages: [{ role: 'user', content: 'hi' }],
      },
    );
    expect(res.status).toBe(500);
    expect(primary.calls.length).toBe(1);
    expect(backup.calls.length).toBe(0);
  });

  test('failover skips a same-type candidate that cannot speak the target format', async () => {
    const { primary, backup } = pair();
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['a', 'b'], scopes: ['proxy'] },
      },
      upstreams: {
        a: {
          type: 'openai-compatible',
          base_url: `${primary.base}/v1`,
          api_key: 'sk-a',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
        b: {
          type: 'openai-compatible',
          base_url: `${backup.base}/v1`,
          api_key: 'sk-b',
          enabled: true,
          formats: [{ type: 'anthropic', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/v1/chat/completions',
      token,
      {
        model: 'a:m',
        messages: [{ role: 'user', content: 'hi' }],
      },
    );
    expect(res.status).toBe(500);
    expect(primary.calls.length).toBe(1);
    expect(backup.calls.length).toBe(0);
  });

  test('enabled failover walks to a same-type candidate that speaks the target format', async () => {
    const { primary, backup } = pair();
    const { configPath, token } = setup({
      failover: { enabled: true, max_retries: 3 },
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['a', 'b'], scopes: ['proxy'] },
      },
      upstreams: {
        a: { type: 'openai-compatible', base_url: `${primary.base}/v1`, api_key: 'sk-a', enabled: true },
        b: { type: 'openai-compatible', base_url: `${backup.base}/v1`, api_key: 'sk-b', enabled: true },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/v1/chat/completions',
      token,
      {
        model: 'a:m',
        messages: [{ role: 'user', content: 'hi' }],
      },
    );
    expect(res.status).toBe(200);
    expect(backup.calls.length).toBe(1);
  });
});

describe('allow and deny model globs', () => {
  test('deny gpt-* blocks matching models and hides them from /v1/models', async () => {
    const upstream = fakeUpstream((req) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith('/models')) {
        return Response.json({ data: [{ id: 'gpt-4o' }, { id: 'claude-3' }] });
      }
      return Response.json({
        id: 'x',
        object: 'chat.completion',
        created: 1,
        model: 'claude-3',
        choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
      });
    });
    const { configPath, token } = setup({
      clients: {
        test: {
          token_hash: runtime.crypto.sha256('ocp_it_token_123'),
          upstreams: ['paid'],
          scopes: ['proxy'],
          denied_models: ['gpt-*'],
        },
      },
      upstreams: {
        paid: { type: 'openai-compatible', base_url: `${upstream.base}/v1`, api_key: 'sk-paid', enabled: true },
      },
    });
    const handler = createProxyHandler({ configPath, runtime });
    const listed = await handler(
      new Request('http://127.0.0.1:7410/v1/models', { headers: { authorization: `Bearer ${token}` } }),
    );
    expect(listed.status).toBe(200);
    const models = (await listed.json()) as { data: Array<{ id: string }> };
    expect(models.data.map((row) => row.id)).toEqual(['claude-3']);
    const denied = await chat(handler, 'http://127.0.0.1:7410/v1/chat/completions', token, {
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(denied.status).toBe(403);
    const allowed = await chat(handler, 'http://127.0.0.1:7410/v1/chat/completions', token, {
      model: 'claude-3',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(allowed.status).toBe(200);
  });

  test('allow gpt-* permits only matching models', async () => {
    const upstream = fakeUpstream((req) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith('/models')) {
        return Response.json({ data: [{ id: 'gpt-4o' }, { id: 'claude-3' }] });
      }
      return Response.json({
        id: 'x',
        object: 'chat.completion',
        created: 1,
        model: 'gpt-4o',
        choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
      });
    });
    const { configPath, token } = setup({
      clients: {
        test: {
          token_hash: runtime.crypto.sha256('ocp_it_token_123'),
          upstreams: ['paid'],
          scopes: ['proxy'],
          allowed_models: ['gpt-*'],
        },
      },
      upstreams: {
        paid: { type: 'openai-compatible', base_url: `${upstream.base}/v1`, api_key: 'sk-paid', enabled: true },
      },
    });
    const handler = createProxyHandler({ configPath, runtime });
    const listed = await handler(
      new Request('http://127.0.0.1:7410/v1/models', { headers: { authorization: `Bearer ${token}` } }),
    );
    const models = (await listed.json()) as { data: Array<{ id: string }> };
    expect(models.data.map((row) => row.id)).toEqual(['gpt-4o']);
    const allowed = await chat(handler, 'http://127.0.0.1:7410/v1/chat/completions', token, {
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(allowed.status).toBe(200);
    const denied = await chat(handler, 'http://127.0.0.1:7410/v1/chat/completions', token, {
      model: 'claude-3',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(denied.status).toBe(403);
  });
});

describe('provider id prefix', () => {
  test('id:model routes to the named provider and strips the id', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            id: 'x',
            object: 'chat.completion',
            created: 1,
            model: 'm',
            choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['my-prov'], scopes: ['proxy'] },
      },
      upstreams: {
        'my-prov': {
          id: 'myprov',
          type: 'openai-compatible',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-local',
          enabled: true,
        },
      },
    });
    const handler = createProxyHandler({ configPath, runtime });
    const byId = await chat(handler, 'http://127.0.0.1:7410/v1/chat/completions', token, {
      model: 'myprov:m',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(byId.status).toBe(200);
    expect(JSON.parse(upstream.calls[0]?.body ?? '{}').model).toBe('m');
    const byName = await chat(handler, 'http://127.0.0.1:7410/v1/chat/completions', token, {
      model: 'my-prov:m',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(byName.status).toBe(200);
    expect(JSON.parse(upstream.calls[1]?.body ?? '{}').model).toBe('m');
  });
});

describe('free-lane shaping after translation', () => {
  const openaiSse = [
    'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"test-model","choices":[{"index":0,"delta":{"content":"pong"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":1,"total_tokens":4}}',
    'data: [DONE]',
    '',
  ].join('\n');

  test('Anthropic non-stream free-lane request is shaped as OpenAI and returned as Anthropic JSON', async () => {
    const upstream = fakeUpstream(() => new Response(openaiSse, { headers: { 'content-type': 'text/event-stream' } }));
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
      free_lane: { harness_prompt: true },
    });
    const res = await chat(createProxyHandler({ configPath, runtime }), 'http://127.0.0.1:7410/v1/messages', token, {
      model: 'opencode-free:test-model',
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 8,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type') ?? '').toContain('application/json');
    const forwarded = JSON.parse(upstream.calls[0]?.body ?? '{}');
    expect(upstream.calls[0]?.path).toBe('/v1/chat/completions');
    expect(forwarded.stream).toBe(true);
    expect(String(forwarded.messages[0]?.content ?? '')).toContain('# Your Model');
    const body = (await res.json()) as { type: string; content: Array<{ text: string }> };
    expect(body.type).toBe('message');
    expect(body.content[0]?.text).toBe('pong');
  });

  test('Gemini free-lane request is translated then shaped', async () => {
    const upstream = fakeUpstream(() => new Response(openaiSse, { headers: { 'content-type': 'text/event-stream' } }));
    const { configPath, token } = setup({
      upstreams: { 'opencode-free': { type: 'opencode-free', base_url: `${upstream.base}/v1`, enabled: true } },
      free_lane: { harness_prompt: true },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/gemini/v1beta/models/opencode-free:test-model:generateContent',
      token,
      { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
    );
    expect(res.status).toBe(200);
    const forwarded = JSON.parse(upstream.calls[0]?.body ?? '{}');
    expect(upstream.calls[0]?.path).toBe('/v1/chat/completions');
    expect(String(forwarded.messages[0]?.content ?? '')).toContain('# Your Model');
    const body = (await res.json()) as { candidates: Array<{ content: { parts: Array<{ text: string }> } }> };
    expect(body.candidates[0]?.content.parts[0]?.text).toBe('pong');
  });
});

describe('latent bug regressions', () => {
  test('colon-containing model ids are checked against token model rules unchanged', async () => {
    const upstream = fakeUpstream(() =>
      Response.json({
        id: 'x',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
      }),
    );
    const { configPath, token } = setup({
      clients: {
        test: {
          token_hash: runtime.crypto.sha256('ocp_it_token_123'),
          upstreams: ['local'],
          scopes: ['proxy'],
          allowed_models: ['llama3:*'],
        },
      },
      upstreams: {
        local: {
          type: 'openai',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-local',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      { model: 'llama3:8b', messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(upstream.calls[0]?.body ?? '{}').model).toBe('llama3:8b');
  });

  test('empty stream failure releases the provider concurrency slot', async () => {
    let count = 0;
    const upstream = fakeUpstream(() => {
      count++;
      if (count === 1) return new Response('', { status: 200, headers: { 'content-type': 'text/event-stream' } });
      return Response.json({
        id: 'x',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'second' }, finish_reason: 'stop' }],
      });
    });
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['a'], scopes: ['proxy'] },
      },
      upstreams: {
        a: {
          type: 'openai',
          base_url: `${upstream.base}/v1`,
          api_key: 'sk-a',
          enabled: true,
          concurrency: 1,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const handler = createProxyHandler({ configPath, runtime });
    const first = await chat(handler, 'http://127.0.0.1:7410/openai/v1/chat/completions', token, {
      model: 'a:m',
      stream: true,
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(first.status).toBe(502);
    const second = await chat(handler, 'http://127.0.0.1:7410/openai/v1/chat/completions', token, {
      model: 'a:m',
      messages: [{ role: 'user', content: 'hi again' }],
    });
    expect(second.status).toBe(200);
    expect(upstream.calls).toHaveLength(2);
  });

  test('a stream reader rejection fails over instead of returning 500', async () => {
    const broken = fakeUpstream(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new Error('reset before first chunk'));
            },
          }),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const good = fakeUpstream(
      () =>
        new Response(
          [
            'data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}',
            'data: [DONE]',
            '',
            '',
          ].join('\n'),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const { configPath, token } = setup({
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['a', 'b'], scopes: ['proxy'] },
      },
      upstreams: {
        a: {
          type: 'openai',
          base_url: `${broken.base}/v1`,
          api_key: 'sk-a',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
        b: {
          type: 'openai',
          base_url: `${good.base}/v1`,
          api_key: 'sk-b',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      { model: 'a:m', stream: true, messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"content":"ok"');
    expect(broken.calls).toHaveLength(1);
    expect(good.calls).toHaveLength(1);
  });

  test('a successful direct egress after a dead egress does not fail over', async () => {
    const first = fakeUpstream(() =>
      Response.json({
        id: 'from-a',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'from-a' }, finish_reason: 'stop' }],
      }),
    );
    const second = fakeUpstream(() =>
      Response.json({
        id: 'from-b',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'from-b' }, finish_reason: 'stop' }],
      }),
    );
    const { configPath, token } = setup({
      egress: 'http://127.0.0.1:1,direct',
      clients: {
        test: { token_hash: runtime.crypto.sha256('ocp_it_token_123'), upstreams: ['a', 'b'], scopes: ['proxy'] },
      },
      upstreams: {
        a: {
          type: 'openai',
          base_url: `${first.base}/v1`,
          api_key: 'sk-a',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
        b: {
          type: 'openai',
          base_url: `${second.base}/v1`,
          api_key: 'sk-b',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      { model: 'a:m', messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: 'from-a' });
    expect(first.calls).toHaveLength(1);
    expect(second.calls).toHaveLength(0);
  });

  test('failover max_retries counts usable candidates, not skipped disabled ones', async () => {
    const failing = fakeUpstream(() => new Response('{"error":"down"}', { status: 500 }));
    const good = fakeUpstream(() =>
      Response.json({
        id: 'from-c',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'from-c' }, finish_reason: 'stop' }],
      }),
    );
    const { configPath, token } = setup({
      failover: { enabled: true, max_retries: 2 },
      clients: {
        test: {
          token_hash: runtime.crypto.sha256('ocp_it_token_123'),
          upstreams: ['a', 'b', 'c'],
          scopes: ['proxy'],
        },
      },
      upstreams: {
        a: {
          type: 'openai',
          base_url: `${failing.base}/v1`,
          api_key: 'sk-a',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
        b: {
          type: 'openai',
          base_url: `${failing.base}/v1`,
          api_key: 'sk-b',
          enabled: false,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
        c: {
          type: 'openai',
          base_url: `${good.base}/v1`,
          api_key: 'sk-c',
          enabled: true,
          formats: [{ type: 'openai', probe: 'passed' }],
        },
      },
    });
    const res = await chat(
      createProxyHandler({ configPath, runtime }),
      'http://127.0.0.1:7410/openai/v1/chat/completions',
      token,
      { model: 'a:m', messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: 'from-c' });
    expect(good.calls).toHaveLength(1);
  });
});
