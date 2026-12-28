import { describe, expect, test } from 'bun:test';
import { clientFormats } from './translation-control';

describe('token inherited formats', () => {
  test('tokens inherit only passed formats from their scoped upstreams', () => {
    const cfg = {
      upstreams: {
        a: {
          type: 'openai-compatible' as const,
          formats: [
            { type: 'openai' as const, probe: 'passed' as const },
            { type: 'anthropic' as const, probe: 'failed' as const },
            { type: 'gemini' as const, probe: 'passed' as const },
          ],
        },
        b: {
          type: 'openai-compatible' as const,
          formats: [{ type: 'anthropic' as const, probe: 'passed' as const }],
        },
      },
      clients: {
        scoped: { upstreams: ['a', 'b'] },
        single: { upstream: 'b' },
      },
      rules: [],
    } as never;
    expect(clientFormats(cfg, 'scoped').sort()).toEqual(['anthropic', 'gemini', 'openai']);
    expect(clientFormats(cfg, 'single')).toEqual(['anthropic']);
    expect(clientFormats(cfg, 'missing')).toEqual([]);
  });
});
