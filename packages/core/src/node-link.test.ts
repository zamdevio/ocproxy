import { describe, expect, test } from 'bun:test';
import { encodeNodeLinkEnrollment, parseNodeLinkEnrollment } from './node-link';

describe('node-link enrollment', () => {
  test('round-trips encode/parse', () => {
    const raw = encodeNodeLinkEnrollment({
      v: 1,
      kind: 'ocproxy-node-link',
      name: 'vps',
      url: 'http://100.64.0.2:7410',
      token: 'ocp_abc123',
      label: 'spare',
    });
    const parsed = parseNodeLinkEnrollment(raw);
    expect(parsed).toEqual({
      v: 1,
      kind: 'ocproxy-node-link',
      name: 'vps',
      url: 'http://100.64.0.2:7410',
      token: 'ocp_abc123',
      label: 'spare',
    });
  });

  test('rejects wrong kind or missing fields', () => {
    expect(parseNodeLinkEnrollment('{"v":1,"kind":"nope","name":"a","url":"http://x","token":"t"}')).toBeNull();
    expect(parseNodeLinkEnrollment('ocp_only_token')).toBeNull();
    expect(parseNodeLinkEnrollment('')).toBeNull();
  });
});
