import { expect, test } from 'bun:test';
import { canonicalApiUrl } from './aliases';

const path = (raw: string) => canonicalApiUrl(new URL(raw, 'http://127.0.0.1')).pathname;

test('legacy client paths map to tokens', () => {
  expect(path('/api/clients')).toBe('/api/tokens');
  expect(path('/api/clients/a%20b/rotate')).toBe('/api/tokens/a%20b/rotate');
  expect(path('/api/policies/clients/cursor')).toBe('/api/policies/tokens/cursor');
});

test('legacy upstream paths map to providers', () => {
  expect(path('/api/upstreams')).toBe('/api/providers');
  expect(path('/api/upstreams/go/test')).toBe('/api/providers/go/test');
  expect(path('/api/policies/upstreams/openai')).toBe('/api/policies/providers/openai');
});

test('other paths pass through', () => {
  expect(path('/api/tokens')).toBe('/api/tokens');
  expect(path('/api/clientsx')).toBe('/api/clientsx');
  expect(path('/api/providers')).toBe('/api/providers');
  expect(path('/api/upstreamsx')).toBe('/api/upstreamsx');
});

test('query string survives', () => {
  expect(canonicalApiUrl(new URL('http://h/api/clients?x=1')).search).toBe('?x=1');
});
