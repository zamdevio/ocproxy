import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createUnifiedHandler } from '../server';
import type { CliContext } from '../types';
import { replayTrace } from './replay';

const runtime = createBunRuntimeAdapters();

function fakeUpstream(handler: (req: Request) => Response) {
  const calls: Array<{ path: string; body: string }> = [];
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(req) {
      calls.push({ path: new URL(req.url).pathname, body: req.method === 'GET' ? '' : await req.text() });
      return handler(req);
    },
  });
  return {
    base: `http://127.0.0.1:${server.port}`,
    calls,
    stop() {
      server.stop(true);
    },
  };
}

function home(config: Record<string, unknown>, trace: Record<string, unknown>): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-replay-'));
  const paths: PathSet = {
    config: root,
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'logs'),
    runtime: path.join(root, 'runtime'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(root, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify(config), { mode: 0o600 });
  fs.writeFileSync(path.join(paths.data, 'inspector.jsonl'), `${JSON.stringify(trace)}\n`);
  return { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
}

function cleanup(ctx: CliContext, upstream: { stop(): void }) {
  upstream.stop();
  fs.rmSync(ctx.paths.config, { recursive: true, force: true });
}

describe('inspector replay', () => {
  test('a Gemini trace is replayed on the provider path, without the client prefix', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: 'pong' }] }, finishReason: 'STOP' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const ctx = home(
      {
        upstreams: {
          gem: {
            type: 'google',
            base_url: `${upstream.base}/v1beta`,
            api_key: 'sk-upstream',
            enabled: true,
          },
        },
      },
      {
        id: 'trace-gemini',
        timestamp: '2026-12-30T00:00:00.000Z',
        client: 'local',
        model: 'test-model',
        upstream: 'gem',
        protocol: 'gemini',
        method: 'POST',
        path: '/gemini/v1beta/models/test-model:generateContent',
        status: 200,
        latency_ms: 12,
        request_body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }),
      },
    );
    try {
      const result = await replayTrace(ctx, 'trace-gemini');
      expect(result.status).toBe(200);
      expect(upstream.calls).toHaveLength(1);
      expect(upstream.calls[0]?.path).toBe('/v1beta/models/test-model:generateContent');
      expect(upstream.calls[0]?.path.includes('/gemini/')).toBe(false);
    } finally {
      cleanup(ctx, upstream);
    }
  });

  test('a translated Anthropic trace is replayed in the provider format', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(JSON.stringify({ id: 'x', choices: [{ message: { role: 'assistant', content: 'pong' } }] }), {
          headers: { 'content-type': 'application/json' },
        }),
    );
    const ctx = home(
      {
        upstreams: {
          mock: {
            type: 'openai-compatible',
            base_url: `${upstream.base}/v1`,
            api_key: 'sk-upstream',
            enabled: true,
            formats: [{ type: 'openai', probe: 'passed' }],
          },
        },
      },
      {
        id: 'trace-convert',
        timestamp: '2026-12-30T00:00:00.000Z',
        client: 'local',
        model: 'test-model',
        upstream: 'mock',
        protocol: 'anthropic',
        method: 'POST',
        path: '/anthropic/v1/messages',
        status: 200,
        latency_ms: 12,
        request_body: JSON.stringify({
          model: 'test-model',
          max_tokens: 16,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      },
    );
    try {
      const result = await replayTrace(ctx, 'trace-convert');
      expect(result.status).toBe(200);
      expect(upstream.calls).toHaveLength(1);
      expect(upstream.calls[0]?.path).toBe('/v1/chat/completions');
      const body = JSON.parse(upstream.calls[0]?.body ?? '{}') as { messages?: unknown; max_tokens?: number };
      expect(Array.isArray(body.messages)).toBe(true);
      expect(body.max_tokens).toBe(16);
    } finally {
      cleanup(ctx, upstream);
    }
  });

  test('a native trace with empty assistant content is normalized on replay', async () => {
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
    const ctx = home(
      {
        upstreams: {
          mock: {
            type: 'openai',
            base_url: `${upstream.base}/v1`,
            api_key: 'sk-upstream',
            enabled: true,
            formats: [{ type: 'openai', probe: 'passed' }],
          },
        },
      },
      {
        id: 'trace-empty-content',
        timestamp: '2026-12-30T00:00:00.000Z',
        client: 'local',
        model: 'm',
        upstream: 'mock',
        protocol: 'openai',
        method: 'POST',
        path: '/openai/v1/chat/completions',
        status: 400,
        latency_ms: 12,
        request_body: JSON.stringify({
          model: 'm',
          messages: [
            { role: 'user', content: 'hi' },
            {
              role: 'assistant',
              content: [],
              tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'read', arguments: '{}' } }],
            },
            { role: 'tool', tool_call_id: 'call_1', content: 'ok' },
          ],
        }),
      },
    );
    try {
      const result = await replayTrace(ctx, 'trace-empty-content');
      expect(result.status).toBe(200);
      const body = JSON.parse(upstream.calls[0]?.body ?? '{}') as {
        messages: Array<{ role: string; content: unknown }>;
      };
      expect(body.messages[1]?.content).toBeNull();
      expect(body.messages[1]?.role).toBe('assistant');
    } finally {
      cleanup(ctx, upstream);
    }
  });

  test('POST /api/inspector/replay through the unified handler uses the provider path', async () => {
    const upstream = fakeUpstream(
      () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: 'pong' }] }, finishReason: 'STOP' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );
    const admin = 'dashboard-admin-token';
    const ctx = home(
      {
        ui: { token_hash: runtime.crypto.sha256(admin), token_prefix: admin.slice(0, 12) },
        upstreams: {
          gem: {
            type: 'google',
            base_url: `${upstream.base}/v1beta`,
            api_key: 'sk-upstream',
            enabled: true,
          },
        },
      },
      {
        id: 'trace-api',
        timestamp: '2026-12-30T00:00:00.000Z',
        client: 'local',
        model: 'test-model',
        upstream: 'gem',
        protocol: 'gemini',
        method: 'POST',
        path: '/gemini/v1beta/models/test-model:generateContent',
        status: 200,
        latency_ms: 12,
        request_body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }),
      },
    );
    try {
      const handle = createUnifiedHandler(ctx);
      const login = await handle(new Request(`http://127.0.0.1:7410/?token=${encodeURIComponent(admin)}`));
      expect(login.status).toBe(302);
      const cookie = (login.headers.get('set-cookie') ?? '').match(/ocproxy_session=([^;]+)/)?.[1];
      if (!cookie) throw new Error('missing session cookie');
      const session = await handle(
        new Request('http://127.0.0.1:7410/api/session', { headers: { cookie: `ocproxy_session=${cookie}` } }),
      );
      const { csrf } = (await session.json()) as { csrf: string };
      const res = await handle(
        new Request('http://127.0.0.1:7410/api/inspector/replay', {
          method: 'POST',
          headers: {
            cookie: `ocproxy_session=${cookie}`,
            'x-ocproxy-csrf': csrf,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ id: 'trace-api' }),
        }),
      );
      expect(res.status).toBe(200);
      expect(upstream.calls[0]?.path).toBe('/v1beta/models/test-model:generateContent');
    } finally {
      cleanup(ctx, upstream);
    }
  });
});
