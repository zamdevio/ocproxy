import { describe, expect, test } from 'bun:test';
import type { RuntimeProcessPort } from '@ocproxy/core';
import { currentTailnetIp, hostAllowsDirectTailnet, isTailnetAddress, needsLoopbackCompanion } from './tailnet';

function proc(stdout: string, exitCode = 0): RuntimeProcessPort {
  return {
    run: async () => ({ exitCode, stdout, stderr: '' }),
  } as unknown as RuntimeProcessPort;
}

describe('tailnet helpers', () => {
  test('recognizes Tailscale IPv4 and IPv6 addresses only', () => {
    expect(isTailnetAddress('100.64.0.1')).toBe(true);
    expect(isTailnetAddress('100.127.255.254')).toBe(true);
    expect(isTailnetAddress('100.63.0.1')).toBe(false);
    expect(isTailnetAddress('100.128.0.1')).toBe(false);
    expect(isTailnetAddress('fd7a:115c:a1e0::1')).toBe(true);
    expect(isTailnetAddress('192.168.1.10')).toBe(false);
  });

  test('specific non-loopback binds need a loopback companion listener', () => {
    expect(needsLoopbackCompanion('100.64.0.1')).toBe(true);
    expect(needsLoopbackCompanion('192.0.2.5')).toBe(true);
    expect(needsLoopbackCompanion('127.0.0.1')).toBe(false);
    expect(needsLoopbackCompanion('localhost')).toBe(false);
    expect(needsLoopbackCompanion('::1')).toBe(false);
    expect(needsLoopbackCompanion('0.0.0.0')).toBe(false);
    expect(needsLoopbackCompanion('::')).toBe(false);
  });

  test('direct tailnet links require a wildcard or matching tailnet bind', () => {
    expect(hostAllowsDirectTailnet('100.64.0.1', '100.64.0.1')).toBe(true);
    expect(hostAllowsDirectTailnet('0.0.0.0', '100.64.0.1')).toBe(true);
    expect(hostAllowsDirectTailnet('100.64.0.1', '100.64.0.2')).toBe(false);
    expect(hostAllowsDirectTailnet('127.0.0.1', '100.64.0.1')).toBe(false);
    expect(hostAllowsDirectTailnet(null, '100.64.0.1')).toBe(false);
  });

  test('currentTailnetIp rejects non-tailnet command output', async () => {
    expect(await currentTailnetIp(proc('100.64.0.9\n'))).toBe('100.64.0.9');
    expect(await currentTailnetIp(proc('192.168.1.2\n'))).toBeNull();
    expect(await currentTailnetIp(proc('100.64.0.9\n', 1))).toBeNull();
  });
});
