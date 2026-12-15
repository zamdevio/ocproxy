import { describe, expect, test } from 'bun:test';
import { sharedCryptoRuntime } from './crypto';

describe('sharedCryptoRuntime.randomToken', () => {
  test('returns hyphen-free hex of 2*bytes length', () => {
    const token = sharedCryptoRuntime.randomToken(16);
    expect(token).toMatch(/^[0-9a-f]+$/);
    expect(token.includes('-')).toBe(false);
    expect(token.includes('_')).toBe(false);
    expect(token.length).toBe(32);
  });

  test('minted client-style prefix stays selectable as ocp_ + hex', () => {
    const body = sharedCryptoRuntime.randomToken(8);
    const minted = `ocp_${body}`;
    expect(minted).toMatch(/^ocp_[0-9a-f]+$/);
    expect(minted.slice(4).includes('-')).toBe(false);
  });
});
