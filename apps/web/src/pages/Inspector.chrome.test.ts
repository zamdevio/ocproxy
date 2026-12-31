import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('inspector leaves refresh to the shell and keeps gate filter off the header', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Inspector.tsx'), 'utf8');
  const header = source.slice(source.indexOf('<PageHeader'), source.indexOf('/>'));
  expect(header).not.toContain('Refresh');
  expect(header).not.toContain('Gate rejected');
  expect(source).toContain('Gate rejected');
});

test('inspector routes trace management to Settings retention', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Inspector.tsx'), 'utf8');
  expect(source).not.toContain('clearInspector');
  expect(source).toContain("'#/settings#retention'");
  expect(source).toContain('Manage');
});
