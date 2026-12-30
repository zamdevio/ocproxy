import { describe, expect, test } from 'bun:test';
import { formatProbeRequest, formatProbeVerdict } from './format';

const cfg = {
  type: 'openai-compatible' as const,
  base_url: 'https://example.test/v1',
  api_key: 'sk-test',
};

describe('format probe', () => {
  test('builds adapter-auth requests for each declared format', () => {
    const openai = formatProbeRequest(cfg, 'openai', 'model-a');
    expect(openai.url).toBe('https://example.test/v1/chat/completions');
    expect(openai.headers.authorization).toBe('Bearer sk-test');
    expect(openai.headers['x-api-key']).toBeUndefined();
    expect(openai.body.max_completion_tokens).toBe(16);

    const anthropic = formatProbeRequest(cfg, 'anthropic', 'model-a');
    expect(anthropic.url).toBe('https://example.test/v1/messages');
    expect(anthropic.headers.authorization).toBeUndefined();
    expect(anthropic.headers['x-api-key']).toBe('sk-test');
    expect(anthropic.headers['anthropic-version']).toBe('2023-06-01');
    expect(anthropic.body.max_tokens).toBe(16);

    const compatibleGemini = formatProbeRequest(cfg, 'gemini', 'model-a');
    expect(compatibleGemini.headers.authorization).toBeUndefined();
    expect(compatibleGemini.headers['x-goog-api-key']).toBe('sk-test');

    const nativeAnthropic = formatProbeRequest(
      { type: 'anthropic', base_url: 'https://api.anthropic.com/v1', api_key: 'sk-ant' },
      'anthropic',
      'model-a',
    );
    expect(nativeAnthropic.headers['x-api-key']).toBe('sk-ant');
    expect(nativeAnthropic.headers['anthropic-version']).toBe('2023-06-01');

    const gemini = formatProbeRequest(
      { ...cfg, type: 'google', base_url: 'https://example.test/v1beta' },
      'gemini',
      'model-a',
    );
    expect(gemini.url).toBe('https://example.test/v1beta/models/model-a:generateContent');
    expect(gemini.headers['x-goog-api-key']).toBe('sk-test');
    expect(gemini.body.generationConfig).toEqual({ maxOutputTokens: 16 });
  });

  test('replays opencode-free identity headers from the loaded config', () => {
    const req = formatProbeRequest({ type: 'opencode-free' }, 'openai', 'big-pickle', {
      identity: { authorization: 'public', user_agent: 'opencode-cli', client: 'cli' },
    } as never);
    expect(req.headers.authorization).toBe('Bearer public');
    expect(req.headers['user-agent']).toBe('opencode-cli');
    expect(req.headers['x-opencode-client']).toBe('cli');
    expect(req.headers['x-opencode-session']).toMatch(/^ses_/);
  });

  test('applies custom provider headers', () => {
    const openai = formatProbeRequest({ ...cfg, headers: { 'x-custom': 'yes' } }, 'openai', 'model-a');
    expect(openai.headers['x-custom']).toBe('yes');
  });

  test('passes only valid completions and decodes errors through the IR', () => {
    const openai = JSON.stringify({
      choices: [{ message: { content: 'pong' }, finish_reason: 'stop' }],
    });
    expect(formatProbeVerdict('openai', 200, openai, 'application/json').ok).toBe(true);
    expect(formatProbeVerdict('openai', 200, '{}', 'application/json').ok).toBe(false);
    expect(
      formatProbeVerdict(
        'openai',
        200,
        JSON.stringify({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] }),
        'application/json',
      ).ok,
    ).toBe(true);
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
