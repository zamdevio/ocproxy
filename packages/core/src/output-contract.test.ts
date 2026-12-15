import { expect, test } from 'bun:test';
import { failureEnvelope, isEnvelope, successEnvelope } from './output-contract';

test('success and failure envelopes keep the same keys', () => {
  const ok = successEnvelope('service status', { state: 'stopped' });
  const bad = failureEnvelope(
    'service start',
    'port_busy',
    'port 7410 is already in use',
    'ocproxy service start --yes',
  );
  expect(Object.keys(ok).sort()).toEqual(['data', 'issues', 'kind', 'meta', 'ok']);
  expect(Object.keys(bad).sort()).toEqual(Object.keys(ok).sort());
  expect(ok.ok).toBe(true);
  expect(ok.kind).toBe('service.status');
  expect(ok.data).toEqual({ state: 'stopped' });
  expect(bad.ok).toBe(false);
  expect(bad.data).toBeNull();
  expect(bad.issues[0]?.code).toBe('port_busy');
  expect(isEnvelope(ok)).toBe(true);
});
