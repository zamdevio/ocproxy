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

test('table rows collapse actions into a labelled 3-dots menu', () => {
  const providers = read('Providers.tsx');
  expect(providers).toContain('<RowMenu');
  expect(providers).toContain('label={`Actions for ${u.name}`}');
  // Every row keeps its primary actions reachable through the menu.
  expect(providers).toMatch(/label: 'Edit'/);
  expect(providers).toMatch(/label: 'Test connection'/);

  const tokens = read('Tokens.tsx');
  expect(tokens).toContain('<RowMenu');
  expect(tokens).toContain('label={`Actions for ${view.name}`}');
  expect(tokens).toMatch(/label: 'Rotate token'/);
  expect(tokens).toMatch(/label: 'Remove'/);

  const nodes = read('Nodes.tsx');
  for (const icon of ['IconEdit', 'IconPower', 'IconProbe', 'IconWake', 'IconDelete', 'IconMint']) {
    expect(nodes).toContain(icon);
  }
  expect(nodes).toContain('aria-label={`Probe ${n.name}`}');

  const policies = read('Policies.tsx');
  expect(policies).toContain('<RowMenu');
  expect(policies).toMatch(/label: 'Edit policy'/);
  // Policy tables keep the provider identity system.
  expect(policies).toContain('<ProviderIcon');
});
