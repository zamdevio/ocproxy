import { expect, test } from 'bun:test';
import { detectHostOs } from './hostOs';

test('windows and macos map to their families', () => {
  expect(detectHostOs({ platform: 'win32', env: {}, osRelease: '' })).toMatchObject({
    family: 'windows',
    distro: null,
  });
  expect(detectHostOs({ platform: 'darwin', env: {}, osRelease: '' })).toMatchObject({
    family: 'macos',
    distro: null,
  });
});

test('linux reads the distro id and falls back to generic linux', () => {
  expect(
    detectHostOs({
      platform: 'linux',
      env: {},
      osRelease: 'ID=ubuntu\nID_LIKE=debian\n',
    }),
  ).toMatchObject({ family: 'linux', distro: 'ubuntu' });
  expect(
    detectHostOs({
      platform: 'linux',
      env: {},
      osRelease: 'ID=void\n',
    }),
  ).toMatchObject({ family: 'linux', distro: null });
});

test('termux and ish are detected as mobile hosts', () => {
  expect(
    detectHostOs({
      platform: 'linux',
      env: { TERMUX_VERSION: '0.118' },
      osRelease: 'ID=ubuntu\n',
    }),
  ).toMatchObject({ family: 'android', distro: null });
  expect(
    detectHostOs({
      platform: 'linux',
      env: {},
      osRelease: 'ID=alpine\n',
      hasIsh: true,
    }),
  ).toMatchObject({ family: 'ios', distro: null });
});

test('an unknown platform stays undetected', () => {
  expect(detectHostOs({ platform: 'aix', env: {}, osRelease: '' })).toMatchObject({
    family: null,
    distro: null,
  });
});
