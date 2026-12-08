import { expect, test } from 'bun:test';
import { parseArgs } from './args';

test('parses flags, aliases and positionals', () => {
  const { flags, positional } = parseArgs(['nodes', 'list', '-j', '--port', '9000']);
  expect(positional).toEqual(['nodes', 'list']);
  expect(flags.json).toBe(true);
  expect(flags.port).toBe('9000');
});
