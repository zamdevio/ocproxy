import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

// Overview must pad in the zone the server reported, not its own clock.
test('Overview pads the series with the server bucket zone (BUG-058)', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Overview.tsx'), 'utf8');
  expect(source).toContain('usage?.bucket_zone || timeZone');
  expect(source).toContain('padSeries(usage?.series || [], usage?.bucket_zone || timeZone)');
  // The badge shows the bucket zone too, so the label cannot drift again.
  expect(source).toContain('{usage?.bucket_zone || timeZone || activeTimeZone()}');
});
