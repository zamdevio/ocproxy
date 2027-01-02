/**
 * Calendar-day helpers for series bucketed by the server in a named zone.
 * The API reports which zone it bucketed into (`bucket_zone`); padding and
 * labeling must use that same zone so zero-days align with the data days.
 */

/** The calendar day (`YYYY-MM-DD`) that `ts` falls on in `zone`. */
export function zoneDay(ts: number, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ts));
}

/** Epoch ms at the moment local midnight of `day` begins in `zone`. */
export function zoneDayStartMs(day: string, zone: string): number {
  const guess = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(guess)) throw new Error(`invalid day: ${day}`);
  // Walk from UTC midnight to true local midnight: measure the zone offset at
  // the guess, correct, and re-measure once (covers DST-shifted corrections).
  let start = guess;
  for (let i = 0; i < 2; i++) {
    const corrected = guess - zoneOffsetMs(start, zone);
    if (corrected === start) break;
    start = corrected;
  }
  return start;
}

function zoneOffsetMs(ts: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ts));
  const pick = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? '0');
  const asUtc = Date.UTC(pick('year'), pick('month') - 1, pick('day'), pick('hour'), pick('minute'), pick('second'));
  return asUtc - Math.floor(ts / 1000) * 1000;
}

export interface SeriesDay {
  day: string;
  requests: number;
  errors: number;
  ms: number;
}

/** Pad to the last 7 days in the given zone, oldest first. */
export function padSeries(
  series: Array<{ day: string; requests: number; errors: number; ms: number }>,
  zone: string,
  now: number = Date.now(),
): SeriesDay[] {
  const byDay = new Map(series.map((item) => [item.day, item]));
  const days: SeriesDay[] = [];
  const today = zoneDay(now, zone);
  // Step calendar dates in UTC; subtracting fixed 24h from local midnight
  // skips or duplicates a day around DST transitions.
  const todayUtc = Date.parse(`${today}T00:00:00Z`);
  for (let offset = 6; offset >= 0; offset--) {
    const day = new Date(todayUtc - offset * 86_400_000).toISOString().slice(0, 10);
    days.push(byDay.get(day) ?? { day, requests: 0, errors: 0, ms: 0 });
  }
  return days;
}
