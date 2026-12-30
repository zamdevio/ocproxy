import { expect, test } from 'bun:test';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import {
  type BaseTrace,
  captureRequestMedia,
  captureUpstreamResponse,
  mediaDir,
  recordTrace,
  sweepOrphanMedia,
} from './inspector';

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

test('chat capture leaves no media folder when the request has no attachment', () => {
  const id = 'trace-no-media';
  captureRequestMedia(runtime, id, { messages: [{ role: 'user', content: 'hi' }] });
  expect(runtime.fs.statKind(mediaDir(runtime, id))).toBe('missing');
});

test('chat capture writes a media folder only when an attachment is stored', () => {
  const id = 'trace-with-media';
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const media = captureRequestMedia(runtime, id, {
    messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: png } }] }],
  });
  expect(media).toHaveLength(1);
  expect(runtime.fs.statKind(mediaDir(runtime, id))).toBe('directory');
});

test('orphan media folders are removed while live traces keep theirs', () => {
  const live = 'trace-live-media';
  const orphan = 'trace-orphan-media';
  runtime.fs.mkdirp(mediaDir(runtime, live));
  runtime.fs.writeText(runtime.path.join(mediaDir(runtime, live), 'keep.txt'), 'keep');
  runtime.fs.mkdirp(mediaDir(runtime, orphan));
  recordTrace(runtime, {
    id: live,
    timestamp: new Date().toISOString(),
    client: 'test',
    model: 'm',
    upstream: 'mock',
    method: 'POST',
    path: '/openai/v1/chat/completions',
    status: 200,
    latency_ms: 1,
  });
  const removed = sweepOrphanMedia(runtime);
  expect(removed).toContain(orphan);
  expect(runtime.fs.statKind(mediaDir(runtime, orphan))).toBe('missing');
  expect(runtime.fs.statKind(mediaDir(runtime, live))).toBe('directory');
});
