import { expect, test } from 'bun:test';
import { TOAST_TTL_MS } from './Toasts';

test('toast ttl is long enough to read', () => {
  expect(TOAST_TTL_MS).toBeGreaterThanOrEqual(4000);
});
