import { expect, test } from 'bun:test';
import { parseArgs } from './args';
import { buildRegistry } from './registry';

const root = buildRegistry();

test('parses flags, aliases and positionals', () => {
  const { flags, positional } = parseArgs(['nodes', 'list', '-j', '--port', '9000'], root);
  expect(positional).toEqual(['nodes', 'list']);
  expect(flags.json).toBe(true);
  expect(flags.port).toBe('9000');
});

test('boolean --json does not swallow the command name', () => {
  const { flags, positional } = parseArgs(['--json', 'provider', 'list'], root);
  expect(flags.json).toBe(true);
  expect(positional).toEqual(['provider', 'list']);
});

test('-q maps to quiet and does not swallow the next word', () => {
  const { flags, positional } = parseArgs(['-q', 'service', 'status'], root);
  expect(flags.quiet).toBe(true);
  expect(positional).toEqual(['service', 'status']);
});

test('--flag=value sets the value without a second argv entry', () => {
  const { flags, positional } = parseArgs(['service', 'start', '--port=7411'], root);
  expect(flags.port).toBe('7411');
  expect(positional).toEqual(['service', 'start']);
});

test('boolean backup flags leave the subcommand positional', () => {
  const { flags, positional } = parseArgs(['backup', '--all', 'export'], root);
  expect(flags.all).toBe(true);
  expect(positional).toEqual(['backup', 'export']);
});

test('optional --new takes a token when one is present', () => {
  const bare = parseArgs(['pair', 'token', '--new'], root);
  expect(bare.flags.new).toBe(true);
  const custom = parseArgs(['pair', 'token', '--new', 'sixteen-chars-ok'], root);
  expect(custom.flags.new).toBe('sixteen-chars-ok');
});

test('bare --allow stays a boolean so the command can clear the list', () => {
  const { flags } = parseArgs(['token', 'update', 'cursor', '--allow'], root);
  expect(flags.allow).toBe(true);
});

test('repeated --header values are kept', () => {
  const { flags } = parseArgs(['provider', 'set', 'go', '--header', 'X-A: 1', '--header', 'X-B: 2'], root);
  expect(flags.header).toBe('X-A: 1\nX-B: 2');
});
