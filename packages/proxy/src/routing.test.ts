import { describe, expect, test } from 'bun:test';
import { isChatEndpoint, isPassthroughEndpoint } from './routing';

describe('isChatEndpoint', () => {
  test('openai chat completions', () => {
    expect(isChatEndpoint('/v1/chat/completions')).toBe(true);
  });

  test('anthropic messages', () => {
    expect(isChatEndpoint('/v1/messages')).toBe(true);
  });

  test('gemini generate/stream/count actions anywhere in the path', () => {
    expect(isChatEndpoint('/v1beta/models/gemini-2.0-flash:generateContent')).toBe(true);
    expect(isChatEndpoint('/v1beta/models/gemini-2.0-flash:streamGenerateContent')).toBe(true);
    expect(isChatEndpoint('/v1beta/models/gemini-2.0-flash:countTokens')).toBe(true);
  });

  test('non-chat endpoints are not chat', () => {
    expect(isChatEndpoint('/v1/embeddings')).toBe(false);
    expect(isChatEndpoint('/v1/images/generations')).toBe(false);
    expect(isChatEndpoint('/v1/images/edits')).toBe(false);
    expect(isChatEndpoint('/v1/audio/transcriptions')).toBe(false);
    expect(isChatEndpoint('/v1/audio/speech')).toBe(false);
    expect(isChatEndpoint('/v1/videos/generate')).toBe(false);
    expect(isChatEndpoint('/v1/files')).toBe(false);
    expect(isChatEndpoint('/v1/batch')).toBe(false);
    expect(isChatEndpoint('/v1/rerank')).toBe(false);
    expect(isChatEndpoint('/v1/models')).toBe(false);
  });

  test('strips query strings before matching', () => {
    expect(isChatEndpoint('/v1/chat/completions?beta=true')).toBe(true);
  });
});

describe('isPassthroughEndpoint', () => {
  test('recognizes media and utility families', () => {
    expect(isPassthroughEndpoint('/v1/embeddings')).toBe(true);
    expect(isPassthroughEndpoint('/v1/images/edits')).toBe(true);
    expect(isPassthroughEndpoint('/v1/audio/speech')).toBe(true);
    expect(isPassthroughEndpoint('/v1/videos/generate')).toBe(true);
    expect(isPassthroughEndpoint('/v1/files/file-123')).toBe(true);
    expect(isPassthroughEndpoint('/v1/batch')).toBe(true);
    expect(isPassthroughEndpoint('/v1/rerank')).toBe(true);
  });

  test('does not swallow chat routes', () => {
    expect(isPassthroughEndpoint('/v1/chat/completions')).toBe(false);
    expect(isPassthroughEndpoint('/v1/messages')).toBe(false);
  });
});
