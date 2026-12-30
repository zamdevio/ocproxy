import { describe, expect, test } from 'bun:test';
import { forwardHeaders } from './forward-headers';

function req(extra: Record<string, string> = {}): Request {
  return new Request('http://127.0.0.1:7410/anthropic/v1/messages', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ocp_client_token',
      'x-api-key': 'ocp_client_token',
      'x-goog-api-key': 'ocp_client_token',
      cookie: 'ocproxy_session=dashboard-session',
      origin: 'http://127.0.0.1:7410',
      referer: 'http://127.0.0.1:7410/',
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'tools-2024-04-04',
      'content-type': 'application/json',
      'x-custom': 'keep',
      ...extra,
    },
    body: '{}',
  });
}

describe('forwardHeaders', () => {
  test('drops every client credential header on every wire', () => {
    for (const wire of ['openai', 'anthropic', 'gemini'] as const) {
      const out = forwardHeaders(req(), wire);
      expect(out.has('authorization')).toBe(false);
      expect(out.has('x-api-key')).toBe(false);
      expect(out.has('x-goog-api-key')).toBe(false);
      expect(out.has('cookie')).toBe(false);
      expect(out.get('x-custom')).toBe('keep');
      expect(out.get('content-type')).toBe('application/json');
    }
  });

  test('keeps anthropic-version/beta only for the anthropic wire', () => {
    expect(forwardHeaders(req(), 'anthropic').get('anthropic-version')).toBe('2023-06-01');
    expect(forwardHeaders(req(), 'anthropic').get('anthropic-beta')).toBe('tools-2024-04-04');
    expect(forwardHeaders(req(), 'openai').has('anthropic-version')).toBe(false);
    expect(forwardHeaders(req(), 'gemini').has('anthropic-beta')).toBe(false);
  });

  test('strips hop-by-hop and content-length', () => {
    const out = forwardHeaders(
      req({ connection: 'keep-alive', 'content-length': '2', 'proxy-authorization': 'Bearer x' }),
      'openai',
    );
    expect(out.has('connection')).toBe(false);
    expect(out.has('content-length')).toBe(false);
    expect(out.has('proxy-authorization')).toBe(false);
  });
});
