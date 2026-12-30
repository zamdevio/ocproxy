import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('traffic bar track has a used height so percentage fills can paint', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Overview.tsx'), 'utf8');
  const track = source.match(/max-w-\[36px\][^"]*/)?.[0] ?? '';
  expect(track).toMatch(/\b(?:h-full|flex-1)\b/);
});
