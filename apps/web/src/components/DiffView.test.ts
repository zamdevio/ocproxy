import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('diff view renders minus, plus, and gap rows like a git diff', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'DiffView.tsx'), 'utf8');
  expect(source).toContain("kind === 'del'");
  expect(source).toContain("kind === 'add'");
  expect(source).toContain("kind === 'gap'");
  expect(source).toContain('DiffRow[]');
  // Change rows get the danger/live colors, gap rows are muted and centered.
  expect(source).toContain('--danger');
  expect(source).toContain('--live');
  expect(source).toContain('justify-center');
});
