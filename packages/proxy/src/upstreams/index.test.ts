import { describe, expect, test } from 'bun:test';
import { getUpstreamAdapter } from './index';

const cfg = {
  type: 'openai-compatible' as const,
  base_url: 'https://compat.example/v1',
  api_key: 'sk-compat',
  default_model: 'ignored-default',
};

function ctx(incomingPath: string) {
  return {
    cfg,
    config: { upstreams: {}, clients: {}, rules: [] },
    protocol: 'openai',
    incomingPath,
    now: 0,
  } as never;
}

describe('cross-format adapter wrapper', () => {
  test('OpenAI-compatible Gemini uses the handler path and Gemini auth', () => {
    const adapter = getUpstreamAdapter('openai-compatible', 'gemini');
    const url = adapter.buildUrl(ctx('/v1beta/models/real-model:generateContent'));
    expect(url.pathname).toBe('/v1/models/real-model:generateContent');
    expect(url.pathname).not.toContain('ignored-default');
    const headers = new Headers();
    adapter.applyAuth(ctx('/v1beta/models/real-model:generateContent'), headers);
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('x-goog-api-key')).toBe('sk-compat');
  });

  test('OpenAI-compatible Anthropic sends x-api-key and anthropic-version', () => {
    const adapter = getUpstreamAdapter('openai-compatible', 'anthropic');
    const url = adapter.buildUrl(ctx('/v1/messages/count_tokens'));
    expect(url.pathname).toBe('/v1/messages/count_tokens');
    const headers = new Headers();
    adapter.applyAuth(ctx('/v1/messages'), headers);
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('x-api-key')).toBe('sk-compat');
    expect(headers.get('anthropic-version')).toBe('2023-06-01');
  });

  test('Anthropic provider speaking OpenAI does not add ?stream=1', () => {
    const adapter = getUpstreamAdapter('anthropic', 'openai', true);
    const url = adapter.buildUrl({
      cfg: { type: 'anthropic', base_url: 'https://api.anthropic.com/v1', api_key: 'sk-ant' },
      config: { upstreams: {}, clients: {}, rules: [] },
      protocol: 'openai',
      incomingPath: '/v1/chat/completions',
      now: 0,
    } as never);
    expect(url.pathname).toBe('/v1/chat/completions');
    expect(url.search).toBe('');
    const headers = new Headers();
    adapter.applyAuth(
      {
        cfg: { type: 'anthropic', base_url: 'https://api.anthropic.com/v1', api_key: 'sk-ant' },
        config: { upstreams: {}, clients: {}, rules: [] },
        protocol: 'openai',
        incomingPath: '/v1/chat/completions',
        now: 0,
      } as never,
      headers,
    );
    expect(headers.get('authorization')).toBe('Bearer sk-ant');
    expect(headers.get('x-api-key')).toBeNull();
  });
});
