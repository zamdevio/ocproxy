import { describe, expect, test } from 'bun:test';
import type { Config } from '@ocproxy/core';
import {
  type DashboardSession,
  inRevokeScope,
  onHost,
  parseHostPattern,
  parseRevokeScope,
  sessionExpired,
  sessionLifetime,
  storedSurface,
} from './dashboard-sessions';

const HOUR = 60 * 60 * 1000;

function cfg(ui: Record<string, unknown> = {}): Config {
  return { ui } as unknown as Config;
}

function session(surface: DashboardSession['surface'], created = 0, seen = created): DashboardSession {
  return { csrf: 'c', created, seen, publicId: 'p', requests: 0, label: 'test', surface, host: '' };
}

describe('sessionLifetime', () => {
  test('defaults keep the historical 12 h sliding TTL and 8x cap everywhere', () => {
    expect(sessionLifetime(cfg(), 'local')).toEqual({ slidingMs: 12 * HOUR, maxAgeMs: 96 * HOUR });
    expect(sessionLifetime(cfg(), 'cloudflared')).toEqual({ slidingMs: 12 * HOUR, maxAgeMs: 96 * HOUR });
    expect(sessionLifetime(cfg(), 'unknown')).toEqual({ slidingMs: 12 * HOUR, maxAgeMs: 96 * HOUR });
  });

  test('remote TTL applies only to remote surfaces; legacy rows keep the local TTL', () => {
    const config = cfg({ session_ttl_ms: 24 * HOUR, session_ttl_remote_ms: 2 * HOUR });
    expect(sessionLifetime(config, 'tailscale').slidingMs).toBe(2 * HOUR);
    expect(sessionLifetime(config, 'outside').slidingMs).toBe(2 * HOUR);
    expect(sessionLifetime(config, 'local').slidingMs).toBe(24 * HOUR);
    expect(sessionLifetime(config, 'unknown').slidingMs).toBe(24 * HOUR);
  });

  test('explicit absolute cap replaces the 8x rule', () => {
    expect(sessionLifetime(cfg({ session_max_age_ms: 5 * HOUR }), 'local').maxAgeMs).toBe(5 * HOUR);
  });
});

describe('sessionExpired', () => {
  test('sliding and absolute limits both end a session', () => {
    const config = cfg({ session_ttl_ms: 10 * HOUR, session_max_age_ms: 20 * HOUR });
    expect(sessionExpired(session('local', 0, 0), 9 * HOUR, config)).toBe(false);
    expect(sessionExpired(session('local', 0, 0), 11 * HOUR, config)).toBe(true);
    expect(sessionExpired(session('local', 0, 15 * HOUR), 21 * HOUR, config)).toBe(true);
  });
});

describe('inRevokeScope', () => {
  test('a surface revoke ends that surface and legacy rows, never local ones', () => {
    expect(inRevokeScope(session('cloudflared'), 'cloudflared')).toBe(true);
    expect(inRevokeScope(session('tailscale'), 'cloudflared')).toBe(false);
    expect(inRevokeScope(session('unknown'), 'cloudflared')).toBe(true);
    expect(inRevokeScope(session('local'), 'cloudflared')).toBe(false);
  });

  test('remote covers every non-local surface', () => {
    expect(inRevokeScope(session('tailscale'), 'remote')).toBe(true);
    expect(inRevokeScope(session('outside'), 'remote')).toBe(true);
    expect(inRevokeScope(session('local'), 'remote')).toBe(false);
  });
});

describe('parsing', () => {
  test('unknown values are rejected or loaded as unknown', () => {
    expect(parseRevokeScope('cloudflared')).toBe('cloudflared');
    expect(parseRevokeScope('local')).toBeNull();
    expect(parseRevokeScope(undefined)).toBeNull();
    expect(storedSurface(undefined)).toBe('unknown');
    expect(storedSurface('tailscale')).toBe('tailscale');
  });
});

describe('host patterns', () => {
  test('exact hosts and *.suffix wildcards', () => {
    expect(parseHostPattern('OC.Example.com')).toBe('oc.example.com');
    expect(parseHostPattern('*.trycloudflare.com')).toBe('*.trycloudflare.com');
    expect(parseHostPattern('*')).toBeNull();
    expect(parseHostPattern('localhost')).toBeNull();
    expect(parseHostPattern('a.com/path')).toBeNull();
    expect(onHost({ host: 'oc.example.com' }, 'oc.example.com')).toBe(true);
    expect(onHost({ host: 'x.oc.example.com' }, 'oc.example.com')).toBe(false);
    expect(onHost({ host: 'abc-def.trycloudflare.com' }, '*.trycloudflare.com')).toBe(true);
    expect(onHost({ host: 'trycloudflare.com.evil.dev' }, '*.trycloudflare.com')).toBe(false);
    expect(onHost({ host: '' }, '*.trycloudflare.com')).toBe(false);
  });
});
