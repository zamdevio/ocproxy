import { afterEach, expect, test } from 'bun:test';
import { api } from './client';

const originalFetch = globalThis.fetch;
const originalWindow = (globalThis as { window?: unknown }).window;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalWindow === undefined) Reflect.deleteProperty(globalThis, 'window');
  else (globalThis as { window?: unknown }).window = originalWindow;
});

function stubWindow() {
  (globalThis as { window?: unknown }).window = {
    dispatchEvent: () => true,
    location: { href: '' },
  };
}

test('getSession caches the CSRF token so writes do not refetch it', async () => {
  stubWindow();
  let sessionCalls = 0;
  const csrfHeaders: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === '/api/session') {
      sessionCalls += 1;
      return new Response(JSON.stringify({ csrf: 'csrf-cached' }), { status: 200 });
    }
    csrfHeaders.push(new Headers(init?.headers).get('x-ocproxy-csrf') ?? '');
    return new Response(JSON.stringify({ ok: true, token: { name: 'alice' } }), { status: 200 });
  }) as typeof fetch;

  expect((await api.getSession()).csrf).toBe('csrf-cached');
  await api.updateToken('alice', { rpm: 5 });
  await api.updateToken('alice', { rpm: 6 });
  expect(sessionCalls).toBe(1);
  expect(csrfHeaders).toEqual(['csrf-cached', 'csrf-cached']);
});

test('a csrf 403 clears the cached token and retries the write once', async () => {
  stubWindow();
  let sessionCalls = 0;
  let attempts = 0;
  const csrfHeaders: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === '/api/session') {
      sessionCalls += 1;
      return new Response(JSON.stringify({ csrf: `csrf-${sessionCalls}` }), { status: 200 });
    }
    attempts += 1;
    csrfHeaders.push(new Headers(init?.headers).get('x-ocproxy-csrf') ?? '');
    if (attempts === 1) {
      return new Response(JSON.stringify({ error: 'csrf' }), { status: 403 });
    }
    return new Response(JSON.stringify({ ok: true, token: { name: 'alice' } }), { status: 200 });
  }) as typeof fetch;

  expect((await api.getSession()).csrf).toBe('csrf-1');
  await api.updateToken('alice', { rpm: 1 });
  expect(attempts).toBe(2);
  expect(sessionCalls).toBe(2);
  expect(csrfHeaders).toEqual(['csrf-1', 'csrf-2']);
});
