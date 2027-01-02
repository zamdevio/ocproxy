import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.join(import.meta.dir, 'RowMenu.tsx'), 'utf8');

test('RowMenu portals to body with fixed viewport placement instead of clipping in tables', () => {
  expect(source).toContain("from 'react-dom'");
  expect(source).toContain('createPortal(');
  expect(source).toContain("position: 'fixed'");
  expect(source).toContain('role="menu"');
  expect(source).toContain('role="menuitem"');
  expect(source).toContain('window.innerHeight');
});

test('RowMenu items support disabled pending states', () => {
  expect(source).toContain('disabled?: boolean');
  expect(source).toContain('disabled={item.disabled}');
  expect(source).toContain('disabled:pointer-events-none disabled:opacity-40');
});
