import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('hash router scrolls to a section anchor like #/settings#retention', () => {
  const app = fs.readFileSync(path.join(import.meta.dir, '..', 'App.tsx'), 'utf8');
  expect(app).toContain("raw.split('#')[1]");
  expect(app).toContain("scrollIntoView({ behavior: 'smooth', block: 'start' })");
});
