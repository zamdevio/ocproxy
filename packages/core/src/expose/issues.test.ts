import { expect, test } from 'bun:test';
import { classifyCliFailure, formatCliFailure } from './issues';

const result = (exitCode: number, stderr: string, stdout = '') => ({ exitCode, stdout, stderr });

test('a successful command classifies nothing', () => {
  expect(classifyCliFailure('tailscale', result(0, ''))).toBeNull();
});

test('a missing binary is reported as missing with an install hint', () => {
  const failure = classifyCliFailure('cloudflared', result(127, 'cloudflared: command not found'));
  expect(failure?.kind).toBe('missing');
  expect(failure?.hint).toContain('install cloudflared');
});

test('permission problems explain sudo/operator', () => {
  const failure = classifyCliFailure('tailscale', result(1, 'tailscale up failed: permission denied'));
  expect(failure?.kind).toBe('permission');
  expect(failure?.hint).toContain('sudo tailscale set --operator');
  const windows = classifyCliFailure('cloudflared', result(1, 'Access is denied.'));
  expect(windows?.kind).toBe('permission');
});

test('a stopped daemon is called out', () => {
  const failure = classifyCliFailure('tailscale', result(1, 'failed to connect to local tailscaled; not running'));
  expect(failure?.kind).toBe('daemon');
});

test('any other failure keeps the first stderr line', () => {
  const failure = classifyCliFailure('tailscale', result(1, 'something odd happened\nmore'));
  expect(failure?.kind).toBe('other');
  expect(failure?.hint).toBe('something odd happened');
});

test('formatCliFailure renders message + hint', () => {
  const text = formatCliFailure('cloudflared', result(1, 'permission denied'));
  expect(text).toContain('needs more privileges');
  expect(text).toContain('retry with sudo');
});
