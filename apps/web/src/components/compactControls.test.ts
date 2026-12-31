import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const pages = path.join(import.meta.dir, '..', 'pages');
const read = (name: string) => fs.readFileSync(path.join(pages, name), 'utf8');

test('shell refresh is a single icon button with an accessible name', () => {
  const shell = fs.readFileSync(path.join(import.meta.dir, 'Shell.tsx'), 'utf8');
  const textRefresh = shell.match(/Refreshing?…/g) ?? [];
  expect(textRefresh.length).toBeLessThanOrEqual(1); // only the title label
  expect(shell).toContain("aria-label={refreshing ? 'Refreshing' : 'Refresh'}");
  expect(shell.match(/IconRefresh/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
});

test('routing table rows use icon action buttons with titles', () => {
  const providers = read('Providers.tsx');
  expect(providers).toContain('IconEdit');
  expect(providers).toContain('IconTest');
  expect(providers).toContain('aria-label={`Edit ${u.name}`}');

  const tokens = read('Tokens.tsx');
  expect(tokens).toContain('IconEdit');
  expect(tokens).toContain('IconRotate');
  expect(tokens).toContain('aria-label={`Rotate ${view.name}`}');

  const nodes = read('Nodes.tsx');
  for (const icon of ['IconEdit', 'IconPower', 'IconProbe', 'IconWake', 'IconDelete', 'IconMint']) {
    expect(nodes).toContain(icon);
  }
  expect(nodes).toContain('aria-label={`Probe ${n.name}`}');

  const policies = read('Policies.tsx');
  expect(policies).toContain('IconEdit');
  expect(policies).toContain('aria-label={`Edit ${c.name}`}');
});
