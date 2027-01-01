import { describe, expect, test } from 'bun:test';
import { currentSection, sectionHref, withSection } from './sectionLink';

describe('section deep links', () => {
  test('adds ?section= to a clean hash route', () => {
    expect(sectionHref('settings', 'inspector')).toBe('#/settings?section=inspector');
  });

  test('appends &section= when other query params already exist', () => {
    expect(withSection('#/settings?tab=network', 'retention')).toBe('#/settings?tab=network&section=retention');
  });

  test('replaces an existing section and preserves other params', () => {
    expect(withSection('#/settings?section=general&foo=bar', 'inspector')).toBe('#/settings?foo=bar&section=inspector');
  });

  test('reads new and legacy section forms', () => {
    expect(currentSection('#/settings?section=inspector')).toBe('inspector');
    expect(currentSection('#/settings?foo=1&section=retention')).toBe('retention');
    expect(currentSection('#/settings#retention')).toBe('retention');
    expect(currentSection('#/settings')).toBeNull();
  });
});
