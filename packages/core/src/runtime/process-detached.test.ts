import { describe, expect, test } from 'bun:test';
import { bunProcessRuntime } from './bun/process';
import { nodeProcessRuntime } from './node/process';

function shortLived(): { command: string; args: string[] } {
  if (process.platform === 'win32') return { command: 'cmd.exe', args: ['/d', '/c', 'exit', '0'] };
  return { command: 'true', args: [] };
}

describe('spawnDetached windowsHide', () => {
  test('bun runtime accepts windowsHide without throwing', () => {
    const { command, args } = shortLived();
    const pid = bunProcessRuntime.spawnDetached(command, args, { windowsHide: true });
    expect(typeof pid).toBe('number');
    expect(pid).toBeGreaterThanOrEqual(0);
  });

  test('node runtime accepts windowsHide without throwing', () => {
    const { command, args } = shortLived();
    const pid = nodeProcessRuntime.spawnDetached(command, args, { windowsHide: true });
    expect(typeof pid).toBe('number');
    expect(pid).toBeGreaterThanOrEqual(0);
  });
});
