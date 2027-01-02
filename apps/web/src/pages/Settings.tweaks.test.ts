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

test('autosaved switches apply the server settings view (master flips when a surface enables it)', () => {
  const saveSwitch = source.slice(source.indexOf('const saveSwitch'), source.indexOf('const saveExpose'));
  expect(saveSwitch).toContain('applySettings(res)');
});

test('Settings sections have anchor ids for deep links', () => {
  for (const id of ['network-session', 'general', 'inspector-capture', 'usage-settings', 'disk-usage', 'retention']) {
    expect(source).toContain(`id="${id}"`);
  }
  expect(source).toContain('navigateToSection(section)');
});

test('disabled local-only actions open detailed reason dialogs', () => {
  expect(source).toContain('LocalOnlyAction');
  expect(source).toContain('DisabledReason');
  expect(source).toContain('Why is ${label} disabled?');
  expect(source).toContain('useAccess()');
  expect(source).toContain("accessState.can('manage-data')");
  expect(source).toContain('dataCopy.reason');
});

test('T2 inspector capture block consolidates trace cap, retention, and confirmed clear', () => {
  const block = source.slice(source.indexOf('id="inspector-capture"'), source.indexOf('id="disk-usage"'));
  expect(block).toContain('inspector-trace-cap');
  expect(block).toContain('inspector-retention');
  expect(block).toContain('setClearTracesOpen(true)');
  expect(source).toContain('title="Clear inspector traces?"');
  expect(source).toContain('This cannot be undone');
  expect(source).toContain('.clearInspector()');
  const retention = source.slice(source.indexOf('id="retention"'), source.indexOf('id="clear-store"'));
  expect(retention).toContain("(['logs', 'audit'] as const).map");
  expect(retention).not.toContain('storage.retention.inspector');
  expect(retention).not.toContain('storage.retention.usage');
});

test('T3 usage settings block holds usage retention and confirmable clear', () => {
  const block = source.slice(source.indexOf('id="usage-settings"'), source.indexOf('id="disk-usage"'));
  expect(block).toContain('usage-retention');
  expect(block).toContain('storage.retention.usage');
  expect(block).toContain('Clear usage');
  expect(block).toContain("setClearStoreSel('usage')");
});
