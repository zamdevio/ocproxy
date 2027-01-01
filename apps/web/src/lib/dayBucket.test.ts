import { expect, test } from 'bun:test';
import { padSeries, zoneDay, zoneDayStartMs } from './dayBucket';

test('zoneDay buckets by the named zone, not UTC (BUG-058 +08 repro)', () => {
  const ts = Date.parse('2026-12-30T20:00:00Z'); // already 12-31 in +08
  expect(zoneDay(ts, 'UTC')).toBe('2026-12-30');
  expect(zoneDay(ts, 'Asia/Shanghai')).toBe('2026-12-31');
});

test('zoneDayStartMs is local midnight as an epoch instant', () => {
  const start = zoneDayStartMs('2027-01-01', 'Asia/Shanghai');
  expect(new Date(start).toISOString()).toBe('2026-12-31T16:00:00.000Z');
  expect(zoneDay(start, 'Asia/Shanghai')).toBe('2027-01-01');
  expect(zoneDay(start - 1, 'Asia/Shanghai')).toBe('2026-12-31');
});

test('padSeries fills all 7 days in the bucket zone', () => {
  const series = [{ day: '2027-01-01', requests: 5, errors: 0, ms: 100 }];
  const days = padSeries(series, 'Asia/Shanghai');
  expect(days.map((d) => d.day)).toEqual([
    '2026-12-26',
    '2026-12-27',
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
  ]);
  expect(days[0].requests).toBe(0);
  expect(days[6].requests).toBe(5);
});

test('padSeries handles a UTC bucket zone', () => {
  const days = padSeries([], 'UTC');
  expect(days).toHaveLength(7);
  expect(days[6].day).toBe(new Date().toISOString().slice(0, 10));
});
