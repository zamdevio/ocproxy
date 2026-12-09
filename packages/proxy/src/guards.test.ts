import { describe, expect, test } from 'bun:test';
import { checkUpstreamUrl } from './guards';

describe('checkUpstreamUrl', () => {
  test('a normal https upstream is fine', () => {
    expect(checkUpstreamUrl('https://opencode.ai/zen/v1')).toEqual({ ok: true });
  });

  test('localhost is allowed (self-hosted upstreams and tests)', () => {
    expect(checkUpstreamUrl('http://127.0.0.1:8080/v1')).toEqual({ ok: true });
    expect(checkUpstreamUrl('http://localhost:8080/v1')).toEqual({ ok: true });
  });

  test('metadata endpoints are refused', () => {
    for (const url of [
      'http://169.254.169.254/latest/meta-data',
      'http://metadata.google.internal/computeMetadata/v1',
      'http://[fd00:ec2::254]/latest',
      'http://100.100.100.200/latest/meta-data',
    ]) {
      const check = checkUpstreamUrl(url);
      expect(check.ok).toBe(false);
      if (!check.ok) expect(check.kind).toBe('metadata');
    }
  });

  test('the proxy itself is refused as an upstream', () => {
    const check = checkUpstreamUrl('http://127.0.0.1:7410/v1', 'http://127.0.0.1:7410');
    expect(check.ok).toBe(false);
    if (!check.ok) {
      expect(check.kind).toBe('self');
      expect(check.message).toContain('Loop detected');
    }
  });

  test('non-http schemes are refused', () => {
    for (const url of ['file:///etc/passwd', 'ftp://example.com/x', 'gopher://x']) {
      const check = checkUpstreamUrl(url);
      expect(check.ok).toBe(false);
      if (!check.ok) expect(check.kind).toBe('protocol');
    }
  });

  test('garbage is refused, not thrown', () => {
    const check = checkUpstreamUrl('not a url');
    expect(check.ok).toBe(false);
  });
});
