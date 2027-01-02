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

test('token create/edit dialogs omit the redundant denied-models picker', () => {
  const tokens = fs.readFileSync(path.join(import.meta.dir, 'Tokens.tsx'), 'utf8');
  const policies = fs.readFileSync(path.join(import.meta.dir, 'Policies.tsx'), 'utf8');
  for (const source of [nodes, sessions, tokens, policies]) {
    expect(source).not.toContain('mode="deny"');
    expect(source).not.toContain('Denied models');
  }
});
