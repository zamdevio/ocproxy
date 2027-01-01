import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('usage full lists rank tokens and providers by request count and link to Usage settings', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Usage.tsx'), 'utf8');
  expect(source).toContain("import { rankUsage } from './overviewRank'");
  expect(source).toContain('rankUsage(byClient)');
  expect(source).toContain('rankUsage(byUpstream)');
  expect(source).toContain("sectionHref('settings', 'usage')");
  expect(source).toContain('Avg TTFB');
  expect(source).toContain('Manage');
});
