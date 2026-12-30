import { expect, test } from 'bun:test';
import { formatDateTime, resolveTimeZone, timezoneChoices } from './time';

test('timezone choices put UTC first, then Local', () => {
  const choices = timezoneChoices(['America/New_York', 'UTC', 'Europe/London']);
  expect(choices[0]).toEqual({ value: 'UTC', label: 'UTC' });
  expect(choices[1]).toEqual({ value: '', label: 'Local' });
  expect(choices.map((choice) => choice.value)).toContain('America/New_York');
});

test('unset timezone uses the browser zone, and a set zone formats in that zone', () => {
  expect(resolveTimeZone(null, 'Asia/Manila')).toBe('Asia/Manila');
  expect(resolveTimeZone('UTC', 'Asia/Manila')).toBe('UTC');
  const utc = formatDateTime('2026-12-30T00:30:00.000Z', 'UTC');
  const manila = formatDateTime('2026-12-30T00:30:00.000Z', 'Asia/Manila');
  expect(utc).not.toBe(manila);
  expect(utc).toContain('2026');
});
