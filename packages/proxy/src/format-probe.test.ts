import { describe, expect, test } from 'bun:test';
import { formatProbeRequest, formatProbeVerdict } from './format-probe';

const cfg = {
  type: 'openai-compatible' as const,
  base_url: 'https://example.test/v1',
  api_key: 'sk-test',
};

describe('format probe', () => {
  test('builds minimal 1-token requests for each declared format', () => {
    const openai = formatProbeRequest(cfg, 'openai', 'model-a');
    expect(openai.url).toBe('https://example.test/v1/chat/completions');
    expect(openai.headers.authorization).toBe('Bearer sk-test');
    expect(openai.body.max_completion_tokens).toBe(1);

    const anthropic = formatProbeRequest(cfg, 'anthropic', 'model-a');
    expect(anthropic.url).toBe('https://example.test/v1/messages');
    expect(anthropic.headers['x-api-key']).toBe('sk-test');
    expect(anthropic.body.max_tokens).toBe(1);

    const gemini = formatProbeRequest(cfg, 'gemini', 'models/model-a');
    expect(gemini.url).toBe('https://example.test/v1beta/models/models%2Fmodel-a:generateContent');
    expect(gemini.headers['x-goog-api-key']).toBe('sk-test');
    expect(gemini.body.generationConfig).toEqual({ maxOutputTokens: 1 });
  });

  test('passes only valid completions and decodes errors through the IR', () => {
    const openai = JSON.stringify({
      choices: [{ message: { content: 'pong' }, finish_reason: 'stop' }],
    });
    expect(formatProbeVerdict('openai', 200, openai, 'application/json').ok).toBe(true);
    expect(formatProbeVerdict('openai', 200, '{}', 'application/json').ok).toBe(false);
    expect(
      formatProbeVerdict('openai', 401, JSON.stringify({ error: { message: 'bad key' } }), 'application/json'),
    ).toMatchObject({
      ok: false,
      status: 401,
    });
    const gemini = JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'pong' }] }, finishReason: 'STOP' }],
    });
    expect(formatProbeVerdict('gemini', 200, gemini, 'application/json').ok).toBe(true);
  });
});
