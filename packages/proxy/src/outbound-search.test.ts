import { expect, test } from 'bun:test';
import { outboundSearch } from './handler';

test('outboundSearch drops the client key and keeps other query params', () => {
  expect(outboundSearch('?key=secret&alt=sse')).toBe('?alt=sse');
  expect(outboundSearch('?key=secret')).toBe('');
  expect(outboundSearch('')).toBe('');
});
