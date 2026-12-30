import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('shell keeps Ctrl+K and drops duplicate command and theme chrome', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Shell.tsx'), 'utf8');
  expect(source).toContain("key === 'k'");
  expect(source).not.toContain('Command Menu');
  expect(source).not.toContain('>Cmds<');
  expect(source).not.toContain("(['light', 'dark'] as ThemeMode[])");
});
