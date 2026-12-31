import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const srcDir = path.join(import.meta.dir);
const read = (rel: string) => fs.readFileSync(path.resolve(srcDir, rel), 'utf8');

test('shared table and pager expose presets and a custom size', () => {
  const table = read('DataTable.tsx');
  expect(table).toContain('export function DataTable');
  expect(table).toContain('export function Pager');
  expect(table).toContain('export const PAGE_SIZES = [10, 25, 50, 100]');
  expect(table).toContain('aria-label="Rows per page"');
  expect(table).toContain('aria-label="Custom rows per page"');
  expect(table).toContain('aria-label="Previous page"');
  expect(table).toContain('aria-label="Next page"');
});

test('tokens API pages with limit/offset and a total', () => {
  const api = fs.readFileSync(path.join(srcDir, '..', '..', '..', 'cli', 'src', 'api', 'tokens.ts'), 'utf8');
  expect(api).toContain("url.searchParams.get('limit')");
  expect(api).toContain("url.searchParams.get('offset')");
  expect(api).toContain('total: all.length');
});

test('list pages render through DataTable instead of hand-rolled tables', () => {
  const pages = [
    'Tokens.tsx',
    'Providers.tsx',
    'Policies.tsx',
    'Sessions.tsx',
    'Usage.tsx',
    'Overview.tsx',
    'ContextOverrides.tsx',
    'PolicyRules.tsx',
  ];
  for (const name of pages) {
    const src = read(`../pages/${name}`);
    expect(src).toContain('DataTable');
    expect(src).not.toContain('<table');
  }
});

test('device-style pages render as card grids, not cramped tables', () => {
  // Nodes are devices (status, meter, action row per tile) and egress targets
  // are few and chunky — both read better as cards than table rows. Nodes may
  // still keep a small DataTable for its minted-credential list.
  for (const name of ['Nodes.tsx', 'Egress.tsx']) {
    const src = read(`../pages/${name}`);
    expect(src).not.toContain('<table');
  }
  expect(read('../pages/Nodes.tsx')).toContain('grid gap-3 sm:grid-cols-2');
  expect(read('../pages/Egress.tsx')).toContain('grid gap-2 sm:grid-cols-2');
});
