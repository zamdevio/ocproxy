import { expect, test } from 'bun:test';
import { opencodeFreeAdapter } from './opencode-free';

function ctx(overrides: Record<string, unknown> = {}) {
  return {
    cfg: { type: 'opencode-free', ...overrides } as never,
    config: {
      identity: {
        authorization: 'st_abc123',
        user_agent: 'opencode/latest/2.4.6/cli',
        client: 'cli',
        org: 'org_1',
        project: 'proj_1',
      },
    } as never,
    protocol: 'openai',
    incomingPath: '/chat/completions',
    now: 1_700_000_000_000,
  };
}

test('applyAuth replays the CLI fingerprint headers', () => {
  const headers = new Headers();
  opencodeFreeAdapter.applyAuth(ctx(), headers);
  expect(headers.get('authorization')).toBe('Bearer st_abc123');
  expect(headers.get('user-agent')).toBe('opencode/latest/2.4.6/cli');
  expect(headers.get('x-opencode-client')).toBe('cli');
  expect(headers.get('x-opencode-org-id')).toBe('org_1');
  expect(headers.get('x-opencode-project')).toBe('proj_1');
  const session = headers.get('x-opencode-session');
  expect(session).toMatch(/^ses_/);
  expect(headers.get('x-opencode-session-id')).toBe(session);
  expect(headers.get('x-session-id')).toBe(session);
  expect(headers.get('x-session-affinity')).toBe(session);
  expect(headers.get('b3')).toMatch(/^[0-9a-f]{32}-[0-9a-f]{16}-1-[0-9a-f]{16}$/);
  const [traceId, spanId] = headers.get('b3')?.split('-') ?? [];
  expect(traceId).toMatch(/^[0-9a-f]{32}$/);
  expect(spanId).toMatch(/^[0-9a-f]{16}$/);
  expect(headers.get('traceparent')).toBe(`00-${traceId}-${spanId}-01`);
});

test('an explicit session override wins and stays stable across the sticky session', () => {
  const first = new Headers();
  opencodeFreeAdapter.applyAuth(ctx(), first);
  const override = new Headers();
  opencodeFreeAdapter.applyAuth(ctx({ session: 'ses_override' }), override);
  expect(override.get('x-opencode-session')).toBe('ses_override');
  expect(override.get('x-session-id')).toBe('ses_override');
  // The sticky session does not leak between processes' calls in one run.
  const sticky = new Headers();
  opencodeFreeAdapter.applyAuth(ctx(), sticky);
  expect(sticky.get('x-opencode-session')).toBe(first.get('x-opencode-session'));
});

test('the compiled base URL matches the CLI zen endpoint', () => {
  expect(opencodeFreeAdapter.defaultBaseUrl).toBe('https://opencode.ai/zen/v1');
  const url = opencodeFreeAdapter.buildUrl(ctx());
  expect(url.toString()).toBe('https://opencode.ai/zen/v1/chat/completions');
});
