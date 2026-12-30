import { expect, test } from 'bun:test';
import { machineIconKey } from './machineIcon';

test('known distros and platforms pick their icon', () => {
  expect(machineIconKey({ family: 'linux', distro: 'ubuntu' })).toBe('ubuntu');
  expect(machineIconKey({ family: 'linux', distro: 'fedora' })).toBe('fedora');
  expect(machineIconKey({ family: 'linux', distro: null })).toBe('linux');
  expect(machineIconKey({ family: 'windows', distro: null })).toBe('windows');
  expect(machineIconKey({ family: 'macos', distro: null })).toBe('macos');
  expect(machineIconKey({ family: 'android', distro: null })).toBe('android');
  expect(machineIconKey({ family: 'ios', distro: null })).toBe('ios');
});

test('undetected hosts keep the letter fallback', () => {
  expect(machineIconKey(undefined)).toBe('unknown');
  expect(machineIconKey({ family: null, distro: null })).toBe('unknown');
});
