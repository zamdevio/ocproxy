import { expect, test } from 'bun:test';
import path from 'node:path';
import { resolvePathSet } from './paths';
import type { RuntimeAdapters, RuntimeSystemPort } from './runtime/contracts';

function runtimeFor(platform: string, env: Record<string, string | undefined>, home = '/home/u'): RuntimeAdapters {
  const pathPort = platform === 'win32' ? path.win32 : path.posix;
  const system: RuntimeSystemPort = {
    execPath: '/bin/bun',
    cwd: () => '/work',
    now: () => 0,
    homedir: () => home,
    env: (key) => env[key],
    platform,
    argv: [],
    exit: (() => {
      throw new Error('exit');
    }) as never,
    pid: 1,
  };
  return { kind: 'bun', system, path: { ...pathPort, isAbsolute: pathPort.isAbsolute } } as unknown as RuntimeAdapters;
}

test('linux uses XDG defaults', () => {
  const paths = resolvePathSet(runtimeFor('linux', {}));
  expect(paths.config).toBe('/home/u/.config/ocproxy');
  expect(paths.data).toBe('/home/u/.local/share/ocproxy');
  expect(paths.state).toBe('/home/u/.local/state/ocproxy');
  expect(paths.cache).toBe('/home/u/.cache/ocproxy');
  expect(paths.logs).toBe('/home/u/.local/state/ocproxy/logs');
  expect(paths.runtime).toBe('/home/u/.local/state/ocproxy/run');
});

test('linux honours XDG variables', () => {
  const paths = resolvePathSet(
    runtimeFor('linux', {
      XDG_CONFIG_HOME: '/x/config',
      XDG_DATA_HOME: '/x/data',
      XDG_STATE_HOME: '/x/state',
      XDG_CACHE_HOME: '/x/cache',
      XDG_RUNTIME_DIR: '/x/run',
    }),
  );
  expect(paths.config).toBe('/x/config/ocproxy');
  expect(paths.data).toBe('/x/data/ocproxy');
  expect(paths.cache).toBe('/x/cache/ocproxy');
  expect(paths.runtime).toBe('/x/run/ocproxy');
});

test('OCPROXY_HOME overrides everything, per-key env wins over it', () => {
  const paths = resolvePathSet(runtimeFor('linux', { OCPROXY_HOME: '/srv/oc', OCPROXY_CACHE_DIR: '/tmp/c' }));
  expect(paths.config).toBe('/srv/oc');
  expect(paths.data).toBe('/srv/oc/data');
  expect(paths.cache).toBe('/tmp/c');
});

test('macOS uses Library paths', () => {
  const paths = resolvePathSet(runtimeFor('darwin', {}));
  expect(paths.config).toBe('/home/u/Library/Application Support/ocproxy');
  expect(paths.cache).toBe('/home/u/Library/Caches/ocproxy');
  expect(paths.logs).toBe('/home/u/Library/Logs/ocproxy');
});

test('windows uses AppData paths', () => {
  const paths = resolvePathSet(
    runtimeFor('win32', { APPDATA: 'C:\\Users\\u\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }),
    {},
  );
  expect(paths.config).toBe('C:\\Users\\u\\AppData\\Roaming\\ocproxy');
  expect(paths.data).toBe('C:\\Users\\u\\AppData\\Local\\ocproxy');
  expect(paths.logs).toBe('C:\\Users\\u\\AppData\\Local\\ocproxy\\logs');
});
