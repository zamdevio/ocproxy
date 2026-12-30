import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('usage full lists rank tokens and providers by request count', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Usage.tsx'), 'utf8');
  expect(source).toContain("import { rankUsage } from './overviewRank'");
  expect(source).toContain('rankUsage(byClient)');
  expect(source).toContain('rankUsage(byUpstream)');
});
