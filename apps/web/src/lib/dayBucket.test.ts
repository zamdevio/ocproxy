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
    '2026-12-27',
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
  ]);
  expect(days[0].requests).toBe(0);
  expect(days[5].requests).toBe(5);
});

test('padSeries handles a UTC bucket zone', () => {
  const days = padSeries([], 'UTC');
  expect(days).toHaveLength(7);
  expect(days[6].day).toBe(new Date().toISOString().slice(0, 10));
});

test('padSeries keeps every calendar day across DST transitions', () => {
  const spring = padSeries([], 'America/New_York', Date.parse('2027-03-15T16:00:00Z')).map((d) => d.day);
  expect(spring).toEqual([
    '2027-03-09',
    '2027-03-10',
    '2027-03-11',
    '2027-03-12',
    '2027-03-13',
    '2027-03-14',
    '2027-03-15',
  ]);
  const fall = padSeries([], 'America/New_York', Date.parse('2027-11-08T16:00:00Z')).map((d) => d.day);
  expect(fall).toEqual([
    '2027-11-02',
    '2027-11-03',
    '2027-11-04',
    '2027-11-05',
    '2027-11-06',
    '2027-11-07',
    '2027-11-08',
  ]);
});
