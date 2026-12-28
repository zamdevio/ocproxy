import { expect, test } from 'bun:test';
import { canonicalApiUrl } from './api-aliases';

const path = (raw: string) => canonicalApiUrl(new URL(raw, 'http://127.0.0.1')).pathname;

test('legacy client paths map to tokens', () => {
  expect(path('/api/clients')).toBe('/api/tokens');
  expect(path('/api/clients/a%20b/rotate')).toBe('/api/tokens/a%20b/rotate');
  expect(path('/api/policies/clients/cursor')).toBe('/api/policies/tokens/cursor');
});

test('other paths pass through', () => {
  expect(path('/api/tokens')).toBe('/api/tokens');
  expect(path('/api/clientsx')).toBe('/api/clientsx');
  expect(path('/api/policies/upstreams/openai')).toBe('/api/policies/upstreams/openai');
});

test('query string survives', () => {
  expect(canonicalApiUrl(new URL('http://h/api/clients?x=1')).search).toBe('?x=1');
});
