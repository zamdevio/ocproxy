import { describe, expect, test } from 'bun:test';
import { isLocalControl } from './local';

describe('isLocalControl', () => {
  test('requires a loopback peer, a local Host, and no forwarding headers', () => {
    expect(isLocalControl(new Request('http://127.0.0.1:7410/api/config'))).toBe(true);
    expect(isLocalControl(new Request('http://localhost:7410/api/config'))).toBe(true);
    expect(isLocalControl(new Request('http://evil.example:7410/api/config'))).toBe(false);
    expect(
      isLocalControl(
        new Request('http://127.0.0.1:7410/api/config', { headers: { 'x-forwarded-for': '203.0.113.10' } }),
      ),
    ).toBe(false);
    expect(
      isLocalControl(
        new Request('http://127.0.0.1:7410/api/config', { headers: { 'x-ocproxy-peer': '203.0.113.10' } }),
      ),
    ).toBe(false);
  });
});
