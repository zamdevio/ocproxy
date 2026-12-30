import { expect, test } from 'bun:test';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { type BaseTrace, captureUpstreamResponse } from './inspector';

const runtime = createBunRuntimeAdapters();

function delayedSse(): { response: Response; release: () => void } {
  const encoder = new TextEncoder();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const response = new Response(
    new ReadableStream({
      async start(controller) {
        controller.enqueue(encoder.encode('data: hello\n\n'));
        await gate;
        controller.enqueue(encoder.encode('data: world\n\n'));
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
  return { response, release };
}

test('stream Total is measured when the body ends, not at first byte', async () => {
  const startedAt = runtime.system.now();
  const { response, release } = delayedSse();
  const ttfb = runtime.system.now() - startedAt;
  const base: BaseTrace = {
    id: 'trace-stream-total',
    startedAt,
    timestamp: new Date(startedAt).toISOString(),
    client: 'test',
    model: 'm',
    upstream: 'mock',
    method: 'POST',
    path: '/openai/v1/chat/completions',
    streaming: true,
  };
  const capture = captureUpstreamResponse(runtime, base, response, 200, ttfb, ttfb);
  if (!capture.body) throw new Error('missing capture stream');
  const reader = capture.body.getReader();
  const first = await reader.read();
  expect(first.done).toBe(false);
  await Bun.sleep(80);
  release();
  while (!(await reader.read()).done) {
    /* drain */
  }
  const record = await capture.done;
  expect(record.ttfb_ms).toBe(ttfb);
  expect(record.latency_ms).toBeGreaterThanOrEqual((record.ttfb_ms ?? 0) + 50);
});
