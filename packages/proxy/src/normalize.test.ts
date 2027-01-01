import { describe, expect, test } from 'bun:test';
import {
  normalizeAnthropicMessages,
  normalizeChatRequest,
  normalizeGeminiContents,
  normalizeOpenaiMessages,
} from './normalize';

describe('chat request normalization', () => {
  test('OpenAI assistant tool-call turn gets null content; empty user content gets a space', () => {
    const result = normalizeOpenaiMessages([
      { role: 'user', content: '' },
      { role: 'assistant', content: [], tool_calls: [{ id: 'c1' }] },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: '' },
          { type: 'text', text: 'ok' },
        ],
      },
      { role: 'tool', tool_call_id: 'c1', content: [] },
    ]);
    expect(result.messages).toEqual([
      { role: 'user', content: ' ' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'c1' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
      { role: 'tool', tool_call_id: 'c1', content: ' ' },
    ]);
  });

  test('Anthropic drops empty assistant turns and empty system blocks', () => {
    const result = normalizeChatRequest('anthropic', {
      system: [
        { type: 'text', text: '' },
        { type: 'text', text: 'keep' },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: '' }] },
        { role: 'assistant', content: [] },
        {
          role: 'assistant',
          content: [
            { type: 'text', text: '' },
            { type: 'tool_use', id: 't1', name: 'f', input: {} },
          ],
        },
      ],
    });
    expect(result.body.system).toEqual([{ type: 'text', text: 'keep' }]);
    expect(result.body.messages).toEqual([
      { role: 'user', content: ' ' },
      { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'f', input: {} }] },
    ]);
  });

  test('Gemini drops empty text parts and empty content turns', () => {
    const result = normalizeGeminiContents([
      { role: 'user', parts: [{ text: '' }] },
      { role: 'model', parts: [{ text: '' }, { text: 'ok' }] },
      { role: 'user', parts: [{ text: '' }, { functionResponse: { name: 'f', response: {} } }] },
    ]);
    expect(result.contents).toEqual([
      { role: 'model', parts: [{ text: 'ok' }] },
      { role: 'user', parts: [{ functionResponse: { name: 'f', response: {} } }] },
    ]);
  });
});
