import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('traffic chart paints request bars against a used plot height', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Overview.tsx'), 'utf8');
  expect(source).toContain('function TrafficChart');
  expect(source).toContain('const plotH = height - pad.top - pad.bottom');
  expect(source).toContain('(item.requests / maxReq) * plotH');
  expect(source).toContain('h-[420px]');
});
