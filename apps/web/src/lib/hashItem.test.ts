import { expect, test } from 'bun:test';
import { clearHashItem, configOwner, hashItem, itemHref } from './hashItem';

test('hash item reads and clears the item query on a hash route', () => {
  expect(hashItem('#/tokens?item=Grok%20Bot', 'tokens')).toBe('Grok Bot');
  expect(hashItem('#/providers?item=Venice', 'tokens')).toBeNull();
  expect(clearHashItem('#/tokens?item=Grok%20Bot', 'tokens')).toBe('#/tokens');
  expect(itemHref('tokens', 'Domora (Edge)')).toBe('#/tokens?item=Domora%20(Edge)');
});

test('config keys name the token or provider that owns them', () => {
  expect(configOwner('clients.Grok Bot.upstreams', ['Grok Bot', 'Grok'])).toEqual({
    kind: 'token',
    name: 'Grok Bot',
  });
  expect(configOwner('upstreams.opencode-go.base_url', ['opencode-go'])).toEqual({
    kind: 'provider',
    name: 'opencode-go',
  });
  expect(configOwner('port', ['Grok Bot'])).toBeNull();
});
