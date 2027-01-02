import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.join(import.meta.dir, 'Providers.tsx'), 'utf8');

test('provider table merges ID under Provider and Kind under Type with explicit widths', () => {
  expect(source).toContain("key: 'name'");
  expect(source).toContain("header: 'Provider'");
  expect(source).toContain("key: 'type'");
  expect(source).toContain("header: 'Type'");
  expect(source).not.toContain("header: 'ID'");
  expect(source).not.toContain("header: 'Kind'");
  expect(source).toContain("width: '24%'");
  expect(source).toContain('minWidth="920px"');
  expect(source).toContain('overflow-hidden');
});

test('provider status cell stays single-line (test result comes from the toast)', () => {
  expect(source).toContain('inline-flex items-center gap-2 min-w-0 whitespace-nowrap');
  expect(source).not.toContain('flex-wrap items-center gap-x-2');
  expect(source).toContain("label: 'Test connection'");
});

test('provider edit dialog shows the discovered-models capability summary', () => {
  const edit = fs.readFileSync(path.join(import.meta.dir, 'ProviderEdit.tsx'), 'utf8');
  expect(edit).toContain('Discovered models');
  expect(edit).toContain('getModelsRich');
  expect(edit).toContain('No models discovered yet');
});
