import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const nodes = fs.readFileSync(path.join(import.meta.dir, 'Nodes.tsx'), 'utf8');
const sessions = fs.readFileSync(path.join(import.meta.dir, 'Sessions.tsx'), 'utf8');

for (const [name, source] of [
  ['Nodes', nodes],
  ['Sessions', sessions],
]) {
  test(`${name} node-token mint and edit include provider and model allowlists`, () => {
    expect(source).toContain('ModelAllowlistPicker');
    expect(source).toContain('allowed_models:');
    expect(source).toContain('updateNodeToken(');
    expect(source).toContain('Edit allowlist for');
  });
}
