import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type PathSet, loadConfig } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { CONTEXT_DEFAULTS, CONTEXT_STRATEGIES, getContext, resetContext, setContext } from './context-control';
import { ControlError } from './control';
import type { CliContext } from './types';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function home(): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-context-'));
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
  fs.writeFileSync(configFile, JSON.stringify({ port: 7410 }), { mode: 0o600 });
  return { runtime: createBunRuntimeAdapters(), paths, configFile, flags: {}, opts: { quiet: true } };
}

describe('context control', () => {
  test('strategies and defaults come from the schema', () => {
    expect([...CONTEXT_STRATEGIES]).toEqual(['passthrough', 'drop-tool-results', 'trim-oldest', 'truncate-middle']);
    expect(CONTEXT_DEFAULTS).toMatchObject({ strategy: 'passthrough', reserve_output: 1024, keep_tail: 8 });
  });

  test('unconfigured reads as off with defaults', () => {
    expect(getContext(home())).toMatchObject({ configured: false, enabled: false, strategy: 'passthrough' });
  });

  test('every strategy saves, and what the dashboard sends is accepted', () => {
    const ctx = home();
    for (const strategy of CONTEXT_STRATEGIES) {
      const view = setContext(
        ctx,
        {
          enabled: true,
          strategy,
          max_tokens: null,
          reserve_output: 1024,
          safety_margin: 256,
          keep_turns: 3,
          keep_tail: 8,
        },
        'cli',
      );
      expect(view.strategy).toBe(strategy);
      expect(loadConfig(ctx.configFile, ctx.runtime).context?.strategy).toBe(strategy);
    }
  });

  test('max_tokens null goes back to the upstream window', () => {
    const ctx = home();
    expect(setContext(ctx, { max_tokens: 64000 }, 'cli').max_tokens).toBe(64000);
    expect(setContext(ctx, { max_tokens: null }, 'cli').max_tokens).toBeUndefined();
  });

  test('CLI string values are parsed; bad values are refused before writing', () => {
    const ctx = home();
    expect(setContext(ctx, { keep_tail: '5' as unknown as number }, 'cli').keep_tail).toBe(5);
    const before = fs.readFileSync(ctx.configFile, 'utf8');
    expect(() => setContext(ctx, { strategy: 'smart_truncate' }, 'cli')).toThrow(ControlError);
    expect(() => setContext(ctx, { safety_margin: 0.1 }, 'cli')).toThrow(ControlError);
    expect(() => setContext(ctx, { keep_turns: 'abc' as unknown as number }, 'cli')).toThrow(ControlError);
    expect(() => setContext(ctx, { max_tokens: 0 }, 'cli')).toThrow(ControlError);
    expect(fs.readFileSync(ctx.configFile, 'utf8')).toBe(before);
  });

  test('reset removes the section', () => {
    const ctx = home();
    setContext(ctx, { enabled: true }, 'cli');
    expect(resetContext(ctx, 'cli').configured).toBe(false);
    expect(loadConfig(ctx.configFile, ctx.runtime).context).toBeUndefined();
  });
});
