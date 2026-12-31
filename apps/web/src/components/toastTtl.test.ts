import { expect, test } from 'bun:test';
import { TOAST_HOLD_MS, TOAST_TTL_MS } from './Toasts';

test('toast ttl is long enough to read', () => {
  expect(TOAST_TTL_MS).toBeGreaterThanOrEqual(4000);
});

test('holding a toast pauses far beyond the ttl instead of removing it', () => {
  // Regression: hold used to schedule a 0 ms removal, so hover killed the toast.
  expect(TOAST_HOLD_MS).toBeGreaterThan(TOAST_TTL_MS);
});
