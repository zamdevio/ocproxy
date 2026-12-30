import { expect, test } from 'bun:test';
import { clearHashItem, configOwner, configPage, hashItem, isManagedConfigKey, itemHref } from './hashItem';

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

test('config keys that have their own page point at that page', () => {
  expect(configPage('cloudflared.route')).toEqual({ view: 'tunnel', label: 'Tunnel' });
  expect(configPage('ui.expose_tailscale')).toEqual({ view: 'settings', label: 'Settings' });
  expect(configPage('ui.token_hash')).toEqual({ view: 'pairing', label: 'Pairing' });
  expect(configPage('port')).toEqual({ view: 'settings', label: 'Settings' });
  expect(configPage('rules')).toEqual({ view: 'policies', label: 'Policies' });
  expect(configPage('context.max_tokens')).toEqual({ view: 'context', label: 'Context' });
  expect(configPage('failover.enabled')).toEqual({ view: 'failover', label: 'Failover' });
  expect(configPage('storage.inspector.enabled')).toEqual({ view: 'settings', label: 'Settings' });
  expect(configPage('egress')).toEqual({ view: 'egress', label: 'Egress' });
  expect(configPage('defaults.upstream')).toEqual({ view: 'providers', label: 'Providers' });
  expect(configPage('schema_version')).toBeNull();
  expect(isManagedConfigKey('cloudflared.hostname')).toBe(true);
  expect(isManagedConfigKey('schema_version')).toBe(false);
});
