import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(next, files);
    else if (/\.(tsx|ts)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) files.push(next);
  }
  return files;
}

test('dashboard pages use toggles instead of checkboxes', () => {
  const root = path.join(import.meta.dir, '..');
  const hits = walk(root).flatMap((file) => {
    const source = fs.readFileSync(file, 'utf8');
    return source.includes('type="checkbox"') ? [path.relative(root, file)] : [];
  });
  expect(hits).toEqual([]);
});

test('toggle off state keeps a visible thumb', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Toggle.tsx'), 'utf8');
  expect(source).toContain("checked ? 'bg-[var(--btn-primary-ink)]'");
  expect(source).toContain('bg-[var(--ink)]');
  expect(source).not.toContain('bg-[var(--surface)] shadow-xs');
});
