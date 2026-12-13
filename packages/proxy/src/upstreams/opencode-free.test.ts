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

test('an explicit session override wins; rotation is stable per caller between requests', () => {
  const first = new Headers();
  opencodeFreeAdapter.applyAuth(ctx(), first);
  const override = new Headers();
  opencodeFreeAdapter.applyAuth(ctx({ session: 'ses_override' }), override);
  expect(override.get('x-opencode-session')).toBe('ses_override');
  expect(override.get('x-session-id')).toBe('ses_override');
  // A valid client hint (ses_ + 12 hex + 14 base62) is reused as-is.
  const hinted = new Headers({ 'x-opencode-session': 'ses_da4a71627ffe2XjUztBiOQBpzC' });
  opencodeFreeAdapter.applyAuth(ctx(), hinted);
  expect(hinted.get('x-opencode-session')).toBe('ses_da4a71627ffe2XjUztBiOQBpzC');
  // Without a hint, the caller identity keeps one session across requests.
  const again = new Headers({ 'user-agent': 'same-ua' });
  opencodeFreeAdapter.applyAuth(ctx(), again);
  const again2 = new Headers({ 'user-agent': 'same-ua' });
  opencodeFreeAdapter.applyAuth(ctx(), again2);
  expect(again2.get('x-opencode-session')).toBe(again.get('x-opencode-session'));
});

test('the compiled base URL matches the CLI inference endpoint', () => {
  expect(opencodeFreeAdapter.defaultBaseUrl).toBe('https://opencode.ai/inference/openai/v1');
  const url = opencodeFreeAdapter.buildUrl(ctx());
  expect(url.toString()).toBe('https://opencode.ai/inference/openai/v1/chat/completions');
});
