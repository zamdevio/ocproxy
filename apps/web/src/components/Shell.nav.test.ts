import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

function navIcons(source: string): string[] {
  return [...source.matchAll(/id: '[^']+', label: '[^']+', icon: (Icon\w+)/g)].map((match) => match[1]);
}

test('sidebar and command palette give each page a unique icon', () => {
  const shell = fs.readFileSync(path.join(import.meta.dir, 'Shell.tsx'), 'utf8');
  const palette = fs.readFileSync(path.join(import.meta.dir, 'CommandPalette.tsx'), 'utf8');
  const shellIcons = navIcons(shell);
  const paletteIcons = navIcons(palette);
  expect(shellIcons.length).toBeGreaterThan(15);
  expect(new Set(shellIcons).size).toBe(shellIcons.length);
  expect(paletteIcons.length).toBeGreaterThan(10);
  expect(new Set(paletteIcons).size).toBe(paletteIcons.length);
});

test('collapsed sidebar keeps collapse and nav scroll compact', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Shell.tsx'), 'utf8');
  expect(source).toContain('sidebar-nav');
  expect(source).toContain('sidebar-collapse-btn');
  expect(source).not.toContain('sidebar-search');
});

test('header search sits next to refresh and shrinks on small screens', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Shell.tsx'), 'utf8');
  const header = source.slice(source.indexOf('<header'));
  expect(header).toContain('aria-label="Search"');
  expect(header).toContain('md:hidden');
  expect(header.indexOf('aria-label="Search"')).toBeLessThan(header.indexOf('aria-label={refreshing'));
});
