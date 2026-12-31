import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import type { CliContext } from '../types';
import { configHostOf, widenNeeded } from './widen';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup(initialConfig: Record<string, unknown> = {}): CliContext {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-widen-'));
  dirs.push(home);
  const paths: PathSet = {
    config: path.join(home, 'config'),
    data: path.join(home, 'data'),
    state: path.join(home, 'state'),
    cache: path.join(home, 'cache'),
    logs: path.join(home, 'logs'),
    runtime: path.join(home, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const runtime = createBunRuntimeAdapters();
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify({ port: 7410, ...initialConfig }), { mode: 0o600 });
  return { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
}

describe('configHostOf', () => {
  test('defaults to 127.0.0.1 when host is unset', () => {
    expect(configHostOf(setup())).toBe('127.0.0.1');
  });

  test('reads the configured host', () => {
    expect(configHostOf(setup({ host: '0.0.0.0' }))).toBe('0.0.0.0');
  });

  test('ignores empty host values', () => {
    expect(configHostOf(setup({ host: '' }))).toBe('127.0.0.1');
  });
});

describe('widenNeeded', () => {
  test('true when config is loopback', () => {
    expect(widenNeeded(setup(), '0.0.0.0')).toBe(true);
  });

  test('false when config is already wide (no running record)', () => {
    expect(widenNeeded(setup({ host: '0.0.0.0' }), '0.0.0.0')).toBe(false);
  });
});
