import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.join(import.meta.dir, 'Pairing.tsx'), 'utf8');

test('pairing mint dialog sits bottom-left and offers surface chooser', () => {
  expect(source).toContain('align="bottom-left"');
  expect(source).toContain('type Surface =');
  expect(source).toContain("id: 'local'");
  expect(source).toContain("id: 'tailnet'");
  expect(source).toContain("id: 'tunnel'");
  expect(source).toContain('aria-pressed={surface === option.id}');
});

test('surfaces respect exposure flags and reuse one pairing nonce', () => {
  expect(source).toContain('data?.expose !== false');
  expect(source).toContain('data?.expose_tailscale !== false');
  expect(source).toContain('expose && exposeCloudflared');
  expect(source).toContain('pairLink(option.base, minted.nonce)');
  expect(source).toContain('hidden={surface !== option.id}');
  expect(source).toContain('<QrSvg text={link}');
});

test('pairing links to the Settings exposure block via ?section=', () => {
  expect(source).toContain("sectionHref('settings', 'general')");
  expect(source).toContain('Manage exposure');
});
