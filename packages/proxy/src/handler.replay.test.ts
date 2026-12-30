import { describe, expect, test } from 'bun:test';
import { REPLAY_BODY_LIMIT, replayRequestBody } from './handler';

describe('replay request body capture', () => {
  test('JSON bodies within the replay cap are stored whole', () => {
    const body = new TextEncoder().encode(
      JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'x'.repeat(40_000) }] }),
    );
    const stored = replayRequestBody(body, 'application/json');
    expect(stored).toBeDefined();
    expect(() => JSON.parse(stored as string)).not.toThrow();
    expect((stored as string).length).toBeGreaterThan(40_000);
    expect((stored as string).includes('body truncated')).toBe(false);
  });

  test('oversized JSON bodies keep the preview with a replay-too-large marker', () => {
    const big = new TextEncoder().encode(`{"pad":"${'x'.repeat(REPLAY_BODY_LIMIT + 1)}"}`);
    const stored = replayRequestBody(big, 'application/json');
    expect(stored?.includes('not replayable')).toBe(true);
  });

  test('non-JSON bodies keep the short preview unchanged', () => {
    const body = new TextEncoder().encode('plain text body');
    expect(replayRequestBody(body, 'text/plain')).toBe('plain text body');
    expect(replayRequestBody(new Uint8Array(), 'application/json')).toBeUndefined();
  });
});
