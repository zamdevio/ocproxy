import { expect, test } from 'bun:test';
import { formatBytes } from './bytes';

test('bytes format as B, KB, MB, GB with one decimal', () => {
  expect(formatBytes(0)).toBe('0 B');
  expect(formatBytes(512)).toBe('512 B');
  expect(formatBytes(1024)).toBe('1.0 KB');
  expect(formatBytes(1536)).toBe('1.5 KB');
  expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
  expect(formatBytes(3.5 * 1024 * 1024)).toBe('3.5 MB');
  expect(formatBytes(1024 * 1024 * 1024)).toBe('1.0 GB');
});
