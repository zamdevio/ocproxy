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

test('provider status cell wraps instead of overlapping the policy column', () => {
  expect(source).toContain('inline-flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0');
});
