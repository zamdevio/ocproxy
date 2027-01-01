import { expect, test } from 'bun:test';
import { dayInZone, recentDays, zoneDayStartMs } from './day';

test('dayInZone buckets by the named zone, not UTC', () => {
  // 20:00 UTC on 12-30 is already 12-31 in +08.
  const ts = Date.parse('2026-12-30T20:00:00Z');
  expect(dayInZone(ts, 'UTC')).toBe('2026-12-30');
  expect(dayInZone(ts, 'Asia/Shanghai')).toBe('2026-12-31');
});

test('zoneDayStartMs returns local midnight as an epoch instant', () => {
  const start = zoneDayStartMs('2027-01-01', 'Asia/Shanghai');
  expect(dayInZone(start, 'Asia/Shanghai')).toBe('2027-01-01');
  expect(dayInZone(start - 1, 'Asia/Shanghai')).toBe('2026-12-31');
  expect(new Date(start).toISOString()).toBe('2026-12-31T16:00:00.000Z');

  const utcStart = zoneDayStartMs('2027-01-01', 'UTC');
  expect(new Date(utcStart).toISOString()).toBe('2027-01-01T00:00:00.000Z');
});

test('recentDays pads the newest N local days oldest-first', () => {
  const now = Date.parse('2026-12-31T17:30:00Z'); // already 01-01 in Shanghai
  expect(recentDays('Asia/Shanghai', 3, now)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
  expect(recentDays('UTC', 3, now)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31']);
});
