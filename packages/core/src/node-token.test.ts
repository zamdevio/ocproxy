import { describe, expect, test } from 'bun:test';
import {
  encodeNodeTokenEnrollment,
  hostIdFromFingerprint,
  nodeNameFromEnrollmentUrl,
  parseNodeTokenEnrollment,
} from './node-token';

describe('node token enrollment', () => {
  test('round-trips encode/parse without name', () => {
    const raw = encodeNodeTokenEnrollment({
      v: 1,
      kind: 'ocproxy-node-link',
      url: 'http://100.64.0.2:7410',
      token: 'ocp_abc123',
      label: 'spare',
      host_id: 'h_worker-alice-linux-x64_deadbeef',
      expires_at: 'never',
    });
    expect(raw.includes('"name"')).toBe(false);
    const parsed = parseNodeTokenEnrollment(raw);
    expect(parsed).toEqual({
      v: 1,
      kind: 'ocproxy-node-link',
      url: 'http://100.64.0.2:7410',
      token: 'ocp_abc123',
      label: 'spare',
      host_id: 'h_worker-alice-linux-x64_deadbeef',
      expires_at: 'never',
    });
  });

  test('accepts legacy payloads that still include name', () => {
    const parsed = parseNodeTokenEnrollment(
      '{"v":1,"kind":"ocproxy-node-link","name":"vps","url":"http://x:7410","token":"t"}',
    );
    expect(parsed).toEqual({
      v: 1,
      kind: 'ocproxy-node-link',
      url: 'http://x:7410',
      token: 't',
    });
  });

  test('rejects wrong kind or missing fields', () => {
    expect(parseNodeTokenEnrollment('{"v":1,"kind":"nope","url":"http://x","token":"t"}')).toBeNull();
    expect(parseNodeTokenEnrollment('ocp_only_token')).toBeNull();
    expect(parseNodeTokenEnrollment('')).toBeNull();
  });

  test('nodeNameFromEnrollmentUrl', () => {
    expect(nodeNameFromEnrollmentUrl('http://100.64.0.2:7410')).toBe('100.64.0.2');
    expect(nodeNameFromEnrollmentUrl('https://worker.example.com:7410/')).toBe('worker.example.com');
  });

  test('hostIdFromFingerprint is stable for same host fields', () => {
    const fp = { os: 'linux', arch: 'x64', hostname: 'box', user: 'amf' };
    expect(hostIdFromFingerprint(fp)).toBe(hostIdFromFingerprint(fp));
    expect(hostIdFromFingerprint(fp)).toMatch(/^h_box-amf-linux-x64_[0-9a-f]{8}$/);
    expect(hostIdFromFingerprint({ ...fp, user: 'other' })).not.toBe(hostIdFromFingerprint(fp));
  });
});
