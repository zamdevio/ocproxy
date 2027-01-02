/**
 * Calendar-day helpers that bucket instants in a named IANA zone.
 *
 * The dashboard labels its charts with the configured timezone
 * (`ui.timezone`, falling back to the server's local zone), so the day
 * buckets feeding those charts must be computed in the same zone — UTC
 * bucketing mislabels the 00:00–<offset> stretch of every local morning.
 */

/** Epoch ms at the moment local midnight of `day` begins in `zone`. */
export function zoneDayStartMs(day: string, zone: string): number {
  const guess = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(guess)) throw new Error(`invalid day: ${day}`);
  // `guess` treats the day as UTC midnight. Walk to true local midnight by
  // measuring the zone offset at the guess, correcting, and re-measuring
  // once more (covers DST-shifted corrections where the first step lands on
  // the wrong wall-clock day).
  let start = guess;
  for (let i = 0; i < 2; i++) {
    const offset = zoneOffsetMs(start, zone);
    const corrected = guess - offset;
    if (corrected === start) break;
    start = corrected;
  }
  return start;
}

/** The calendar day (`YYYY-MM-DD`) that `ts` falls on in `zone`. */
export function dayInZone(ts: number, zone: string): string {
  // Small positives keep the piecewise arithmetic in int-safe ranges.
  return yamlDay(ts + zoneOffsetMs(ts, zone));
}

/** The newest `count` calendar days in `zone` ending with today, oldest first. */
export function recentDays(zone: string, count: number, now: number): string[] {
  const today = dayInZone(now, zone);
  if (count <= 0) return [];
  // Step calendar dates in UTC so DST transitions neither skip nor duplicate a day.
  const todayUtc = Date.parse(`${today}T00:00:00Z`);
  const days: string[] = [];
  for (let offset = count - 1; offset >= 0; offset--) {
    days.push(new Date(todayUtc - offset * 86_400_000).toISOString().slice(0, 10));
  }
  return days;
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

function yamlDay(shifted: number): string {
  return new Date(shifted).toISOString().slice(0, 10);
}
