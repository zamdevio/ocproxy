import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.join(import.meta.dir, 'Settings.tsx'), 'utf8');

test('Save Settings is disabled until the form has unsaved changes', () => {
  expect(source).toContain('disabled={!dirty || pendingSwitch !== null}');
});

test('expose lockout confirmation shows the blocked recovery card immediately', () => {
  const confirm = source.slice(
    source.indexOf('const key = exposeConfirm'),
    source.indexOf('title="Turn the dashboard off on this surface?"'),
  );
  expect(confirm).toContain("window.dispatchEvent(new Event('ocp:blocked'))");
});

test('Settings sections have anchor ids for deep links', () => {
  for (const id of ['network-session', 'general', 'inspector-capture', 'disk-usage', 'retention']) {
    expect(source).toContain(`id="${id}"`);
  }
});

test('disabled local-only actions open detailed reason dialogs', () => {
  expect(source).toContain('LocalOnlyAction');
  expect(source).toContain('DisabledReason');
  expect(source).toContain('Why is ${label} disabled?');
});
