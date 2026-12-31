import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type PathSet, loadConfig } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import type { CliContext } from '../types';
import { importConfig } from './import';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const SEED = {
  port: 7410,
  ui: { token_hash: 'ui-hash' },
};

function home(): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-import-'));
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
  fs.writeFileSync(configFile, JSON.stringify(SEED), { mode: 0o600 });
  return { runtime: createBunRuntimeAdapters(), paths, configFile, flags: {}, opts: { quiet: true } };
}

describe('config import unknown fields', () => {
  test('unknown keys are stripped, reported, and nothing is written for them', () => {
    const ctx = home();
    const plan = importConfig(
      ctx,
      { port: 7499, not_a_real_key: 1, free_lane: { nope: true }, clients: { alice: { bogus: 'x', token_hash: 'h' } } },
      { merge: true, dryRun: true },
    );
    expect(plan.unknown).toContain('not_a_real_key');
    expect(plan.unknown).toContain('free_lane.nope');
    expect(plan.unknown).toContain('clients.alice.bogus');
    expect(plan.config.free_lane).toEqual({ harness_prompt: false });
    expect(loadConfig(ctx.configFile, ctx.runtime).port).toBe(7410);
  });

  test('an import with only unknown keys still parses to defaults without failing', () => {
    const ctx = home();
    const plan = importConfig(ctx, { bogus_top: 'x' }, { merge: true, dryRun: true });
    expect(plan.unknown).toEqual(['bogus_top']);
    expect(plan.changed).toEqual([]);
  });
});
