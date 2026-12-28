import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type PathSet, loadConfig } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { ControlError } from './control';
import { getFailover, setFailover } from './failover-control';
import type { CliContext } from './types';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function ctx(seed: Record<string, unknown> = {}, legacy?: { enabled: boolean; max_retries: number }): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-failover-'));
  dirs.push(root);
  const paths: PathSet = {
    config: path.join(root, 'config'),
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'state', 'logs'),
    runtime: path.join(root, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify(seed), { mode: 0o600 });
  if (legacy) fs.writeFileSync(path.join(paths.data, 'failover.json'), JSON.stringify(legacy));
  return { runtime: createBunRuntimeAdapters(), paths, configFile, flags: {}, opts: { quiet: true } };
}

describe('failover control', () => {
  test('defaults to enabled with 3 retries', () => {
    expect(getFailover(ctx())).toEqual({ enabled: true, max_retries: 3 });
  });

  test('migrates legacy data/failover.json into config.json on load', () => {
    const c = ctx({}, { enabled: false, max_retries: 7 });
    expect(getFailover(c)).toEqual({ enabled: false, max_retries: 7 });
    expect(loadConfig(c.configFile, c.runtime, c.runtime.path.join(c.paths.data, 'failover.json')).failover).toEqual({
      enabled: false,
      max_retries: 7,
    });
  });

  test('config.json overrides legacy file', () => {
    const c = ctx({ failover: { enabled: true, max_retries: 5 } }, { enabled: false, max_retries: 7 });
    expect(getFailover(c)).toEqual({ enabled: true, max_retries: 5 });
  });

  test('set patches enabled and max_retries, refusing invalid values', () => {
    const c = ctx();
    expect(setFailover(c, { enabled: false, max_retries: 4 })).toEqual({ enabled: false, max_retries: 4 });
    expect(setFailover(c, { max_retries: 10 })).toEqual({ enabled: false, max_retries: 10 });
    expect(() => setFailover(c, { max_retries: 0 })).toThrow(ControlError);
    expect(() => setFailover(c, { max_retries: 21 })).toThrow(ControlError);
  });
});
