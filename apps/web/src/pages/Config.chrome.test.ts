import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.join(import.meta.dir, 'Config.tsx'), 'utf8');

test('config page drops the token and provider name cards', () => {
  expect(source).not.toContain('>API tokens<');
  expect(source).not.toContain('>Providers<');
});

test('config key editor opens in a dialog instead of a side rail', () => {
  expect(source).toContain('<Dialog');
  // The editor shows the key, the value textarea, and Set/Unset inside the dialog.
  expect(source).toContain('setEditValue');
  expect(source).toContain('Unset');
});

test('import dry-run preview renders a git-style diff in a dialog', () => {
  expect(source).toContain('<DiffView');
  // The confirm step shows the same diff, not a sentence list.
  expect(source).toContain('diffRows');
});

test('managed keys stay read-only with an edit redirect inside the dialog', () => {
  expect(source).toContain('isManagedConfigKey');
  expect(source).toContain('Edit on');
  expect(source).toContain('sectionHref(selectedPage.view, section)');
});

test('import dry-run warns about unknown keys and marks them ignored', () => {
  expect(source).toContain('plan.unknown');
  expect(source).toContain('unknown key(s) will be ignored');
});
