import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('shell keeps Ctrl+K and drops duplicate command and theme chrome', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Shell.tsx'), 'utf8');
  expect(source).toContain("key === 'k'");
  expect(source).not.toContain('Command Menu');
  expect(source).not.toContain('>Cmds<');
  expect(source).not.toContain("(['light', 'dark'] as ThemeMode[])");
  expect(source).not.toContain('title="Logout"');
  expect(source).toContain('Profile menu');
  expect(source).toContain("'system', 'light', 'dark'");
  expect(source).toContain('Theme');
  expect(source).toContain('Settings');
  expect(source).toContain('Sign out');
  expect(source).toContain('MachineIcon');
  expect(source).toContain('sidebar-collapse');
  expect(source).not.toContain('transition-all duration-200 ease-out');
});
