import { expect, test } from 'bun:test';
import { canonicalView, viewFromHashValue } from './routing';

test('viewFromHashValue maps hashes, queries, and nested paths to views', () => {
  expect(viewFromHashValue('')).toBe('overview');
  expect(viewFromHashValue('#/')).toBe('overview');
  expect(viewFromHashValue('#/tokens?item=Grok%20Bot')).toBe('tokens');
  expect(viewFromHashValue('#/providers/venice')).toBe('providers');
  expect(viewFromHashValue('#tokens')).toBe('tokens');
});

test('only the provider alias remains; retired aliases fall through', () => {
  expect(canonicalView('upstreams')).toBe('providers');
  expect(canonicalView('clients')).toBe('clients');
  expect(canonicalView('cloudflared')).toBe('cloudflared');
  expect(viewFromHashValue('#/upstreams')).toBe('providers');
  expect(viewFromHashValue('#/clients')).toBe('clients');
});
