import { describe, expect, test } from 'bun:test';
import { presentedClientToken } from '@ocproxy/proxy/src/handler';
import { decodeRequest, encodeRequest } from '@ocproxy/proxy/src/translate/ir';
import { clientFormats } from './translation';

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

describe('Bug A — encode(gemini) builds a full generateContent body', () => {
  test('encodes contents and generationConfig from an OpenAI-decoded IR', () => {
    const ir = decodeRequest('openai', {
      model: 'gemini-2.5-flash',
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'hi' },
        { role: 'user', content: 'again' },
      ],
      max_tokens: 32,
    });
    const { body, dropped } = encodeRequest('gemini', ir);
    expect(body.model).toBe('gemini-2.5-flash');
    expect(Array.isArray(body.contents)).toBe(true);
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: 'be brief' }] },
      { role: 'user', parts: [{ text: 'hello' }] },
      { role: 'model', parts: [{ text: 'hi' }] },
      { role: 'user', parts: [{ text: 'again' }] },
    ]);
    expect(body.generationConfig).toEqual({ maxOutputTokens: 32 });
    expect(dropped).not.toContain('gemini:request body (encode not implemented)');
  });

  test('encodes contents and generationConfig from an Anthropic-decoded IR', () => {
    const ir = decodeRequest('anthropic', {
      model: 'claude-sonnet-4-5',
      system: [{ type: 'text', text: 'sys' }],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }],
      max_tokens: 16,
    });
    const { body } = encodeRequest('gemini', ir);
    expect(body.model).toBe('claude-sonnet-4-5');
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: 'sys' }] },
      { role: 'user', parts: [{ text: 'ping' }] },
    ]);
    expect(body.generationConfig).toEqual({ maxOutputTokens: 16 });
  });
});

describe('Bug B — decode(gemini) lifts model from the request URL', () => {
  test('decodeRequest accepts a URL+body pair and puts the URL model into IR.model', () => {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
    const ir = decodeRequest('gemini', { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] }, { url });
    expect(ir.model).toBe('gemini-2.5-flash');
  });
});

describe('Bug C — Gemini client auth variants', () => {
  test('Bearer, x-goog-api-key, and ?key= all extract the client token', () => {
    const body = { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] };
    const base = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
    expect(
      presentedClientToken(
        new Request(base, { method: 'POST', headers: { authorization: 'Bearer ocp_tok' } }),
        new URL(base),
      ),
    ).toBe('ocp_tok');
    expect(
      presentedClientToken(
        new Request(base, { method: 'POST', headers: { 'x-goog-api-key': 'ocp_tok' } }),
        new URL(base),
      ),
    ).toBe('ocp_tok');
    expect(
      presentedClientToken(new Request(`${base}?key=ocp_tok`, { method: 'POST' }), new URL(`${base}?key=ocp_tok`)),
    ).toBe('ocp_tok');
    expect(presentedClientToken(new Request(base, { method: 'POST' }), new URL(base))).toBe('');
  });
});
