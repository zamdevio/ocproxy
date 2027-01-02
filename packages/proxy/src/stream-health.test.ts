import { expect, test } from 'bun:test';
import { wrapTruncatedSse } from './stream-health';

test('truncated SSE closes a partial event before the synthetic error frame', async () => {
  const state = { truncated: false };
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"partial":'));
      controller.close();
    },
  });
  const wrapped = wrapTruncatedSse('openai', body, state, () => {});
  const text = await new Response(wrapped).text();
  expect(state.truncated).toBe(true);
  expect(text).toContain('data: {"partial":\n\ndata: {"error"');
});
