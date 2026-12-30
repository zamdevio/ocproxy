import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { scheduleServiceRestart } from '../api/hooks';
import type { CliContext } from '../types';
import { startService } from './services';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-config-flag-'));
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
  const spawned: string[][] = [];
  const configFile = path.join(home, 'other.json');
  fs.writeFileSync(configFile, JSON.stringify({ port: 17428, host: '127.0.0.1' }), { mode: 0o600 });
  const ctx: CliContext = {
    runtime: {
      ...runtime,
      process: {
        ...runtime.process,
        spawnDetached: (_cmd, args) => {
          spawned.push(args);
          return 4242;
        },
        isAlive: () => true,
      },
    },
    paths,
    configFile,
    flags: {},
    opts: { quiet: true },
  };
  return { ctx, spawned, configFile };
}

describe('background service config path', () => {
  test('service start forwards --config to the detached process', async () => {
    const { ctx, spawned, configFile } = setup();
    await startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort: 17428,
      host: '127.0.0.1',
      exactPort: true,
      configFile,
    });
    expect(spawned).toHaveLength(1);
    expect(spawned[0]).toContain('--config');
    expect(spawned[0]?.[spawned[0].indexOf('--config') + 1]).toBe(configFile);
  });

  test('dashboard restart forwards --config to the detached process', async () => {
    const { ctx, spawned, configFile } = setup();
    scheduleServiceRestart(ctx);
    await Bun.sleep(600);
    expect(spawned.some((args) => args.includes('restart'))).toBe(true);
    const restart = spawned.find((args) => args.includes('restart'));
    expect(restart).toContain('--config');
    expect(restart?.[restart.indexOf('--config') + 1]).toBe(configFile);
  });
});
