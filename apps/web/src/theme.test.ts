import { expect, test } from 'bun:test';
import { resolveThemePreference } from './theme';

test('theme preference keeps system, light, and dark', () => {
  expect(resolveThemePreference('system')).toBe('system');
  expect(resolveThemePreference('light')).toBe('light');
  expect(resolveThemePreference('dark')).toBe('dark');
  expect(resolveThemePreference('nope')).toBe('system');
});
