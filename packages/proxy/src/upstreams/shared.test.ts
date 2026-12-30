import { describe, expect, test } from 'bun:test';
import { modelsAt } from './shared';

describe('modelsAt', () => {
  test('uses the provider catalog URL and ignores the global override', () => {
    const ctx = {
      cfg: {
        type: 'openai-compatible',
        base_url: 'https://provider.example/v1',
        catalog_url: 'https://provider.example/catalog',
      },
      config: { catalog_url: 'https://global.example/models', upstreams: {}, clients: {}, rules: [] },
      protocol: 'openai',
      incomingPath: '',
      now: 0,
    } as never;
    expect(modelsAt(ctx)).toBe('https://provider.example/catalog');
  });

  test('falls back to the provider base URL even when a global catalog_url is set', () => {
    const ctx = {
      cfg: { type: 'openai-compatible', base_url: 'https://provider.example/v1' },
      config: { catalog_url: 'https://global.example/models', upstreams: {}, clients: {}, rules: [] },
      protocol: 'openai',
      incomingPath: '',
      now: 0,
    } as never;
    expect(modelsAt(ctx)).toBe('https://provider.example/v1/models');
  });
});
