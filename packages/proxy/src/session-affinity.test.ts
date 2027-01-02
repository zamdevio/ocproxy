import { expect, test } from 'bun:test';
import type { UpstreamConfig } from '@ocproxy/core';
import { resolveSession, sessionModeOf } from './session-affinity';

function cfg(overrides: Partial<UpstreamConfig> = {}): UpstreamConfig {
  return { type: 'opencode-go' as const, session_mode: 'auto', ...overrides } as UpstreamConfig;
}

function makeRequest(headers: Record<string, string> = {}): Request {
  return new Request('http://127.0.0.1:7410/openai/v1/chat/completions', {
    method: 'POST',
    headers: new Headers({ 'content-type': 'application/json', ...headers }),
    body: JSON.stringify({ model: 'go', messages: [{ role: 'user', content: 'hi' }] }),
  });
}

test('reuses an explicit x-opencode-session client hint', () => {
  const session = resolveSession(cfg(), makeRequest({ 'x-opencode-session': 'ses_abc123' }));
  expect(session).toBe('ses_abc123');
});

test('static upstream session wins over derivation', () => {
  const session = resolveSession(cfg({ session: 'ses_static_override' }), makeRequest(), 'sys', 'hello');
  expect(session).toBe('ses_static_override');
});

test('derives a stable ses_ id from system prompt + first user message', () => {
  const a = resolveSession(cfg(), makeRequest(), 'You are helpful', 'hello');
  const b = resolveSession(cfg(), makeRequest(), 'You are helpful', 'hello');
  expect(a).not.toBeNull();
  expect(a).toMatch(/^ses_[0-9a-f]{16}$/);
  expect(a).toBe(b);
  // A different opening message yields a different conversation id.
  const c = resolveSession(cfg(), makeRequest(), 'You are helpful', 'goodbye');
  expect(c).not.toBe(a);
});

test('returns null without a hint or fingerprint data', () => {
  expect(resolveSession(cfg(), makeRequest())).toBeNull();
});

test('defaults to auto for Go/Console and off for other provider types', () => {
  expect(sessionModeOf({ type: 'opencode-go' })).toBe('auto');
  expect(sessionModeOf({ type: 'opencode-console' })).toBe('auto');
  expect(sessionModeOf({ type: 'openai' })).toBe('off');
  expect(sessionModeOf({ type: 'opencode-console', session_mode: 'off' })).toBe('off');
});
