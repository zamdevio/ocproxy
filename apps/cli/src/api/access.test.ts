import { describe, expect, test } from 'bun:test';
import { ConfigSchema } from '@ocproxy/core';
import { surfaceCapability } from './access';
import { remoteSurface } from './surface';

function req(url: string, headers: Record<string, string> = {}): Request {
  return new Request(url, { method: 'POST', headers });
}

describe('surface capability tiers', () => {
  test('classifies local, tailnet, cloudflared, and outside requests', () => {
    expect(remoteSurface(req('http://127.0.0.1:7410/api/storage'))).toBeNull();
    expect(remoteSurface(req('https://host.ts.net/api/storage'))).toBe('tailscale');
    expect(remoteSurface(req('https://demo.trycloudflare.com/api/storage'))).toBe('cloudflared');
    expect(remoteSurface(req('http://127.0.0.1:7410/api/storage', { 'x-ocproxy-peer': '203.0.113.9' }))).toBe(
      'outside',
    );
  });

  test('local has full access; public surfaces allow view and deny writes by default', () => {
    const cfg = ConfigSchema.parse({});
    const local = req('http://127.0.0.1:7410/api/storage');
    expect(surfaceCapability(local, cfg, 'manage-data')).toBe(true);
    expect(surfaceCapability(local, cfg, 'manage-tokens')).toBe(true);

    for (const remote of [
      req('https://host.ts.net/api/storage'),
      req('https://demo.trycloudflare.com/api/storage'),
      req('http://127.0.0.1:7410/api/storage', { 'x-ocproxy-peer': '203.0.113.9' }),
    ]) {
      for (const capability of [
        'manage-data',
        'manage-upstreams',
        'manage-tokens',
        'manage-exposure',
        'manage-settings',
      ] as const) {
        expect(surfaceCapability(remote, cfg, capability)).toBe(false);
      }
      expect(surfaceCapability(remote, cfg, 'view')).toBe(true);
    }
  });

  test('per-surface opt-in and view denial are honored', () => {
    const cfg = ConfigSchema.parse({
      ui: {
        access: {
          outside: { 'manage-data': true },
          cloudflared: { view: false, 'manage-tokens': true },
        },
      },
    });
    const outside = req('http://127.0.0.1:7410/api/storage', { 'x-ocproxy-peer': '203.0.113.9' });
    expect(surfaceCapability(outside, cfg, 'manage-data')).toBe(true);
    expect(surfaceCapability(outside, cfg, 'manage-tokens')).toBe(false);

    const tunnel = req('https://demo.trycloudflare.com/api/storage');
    expect(surfaceCapability(tunnel, cfg, 'view')).toBe(false);
    expect(surfaceCapability(tunnel, cfg, 'manage-data')).toBe(false);
    expect(surfaceCapability(tunnel, cfg, 'manage-tokens')).toBe(true);
  });
});
