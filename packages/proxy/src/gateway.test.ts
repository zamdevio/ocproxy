import { describe, expect, test } from 'bun:test';
import { stripGatewayPrefix } from './gateway';

describe('stripGatewayPrefix', () => {
  test('strips /gateway mount for worker paths', () => {
    expect(stripGatewayPrefix('/gateway/openai/v1/chat/completions', '/gateway')).toBe('/openai/v1/chat/completions');
    expect(stripGatewayPrefix('/gateway/v1/models', '/gateway')).toBe('/v1/models');
    expect(stripGatewayPrefix('/gateway', '/gateway')).toBe('/');
    expect(stripGatewayPrefix('/gateway/', '/gateway')).toBe('/');
  });

  test('leaves paths alone without a prefix', () => {
    expect(stripGatewayPrefix('/openai/v1/chat/completions', '')).toBe('/openai/v1/chat/completions');
  });
});
