import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.join(import.meta.dir, 'ConnectionBanner.tsx'), 'utf8');

test('blocked surface recovery card listens for the 403 code', () => {
  expect(source).toContain('dashboard_not_exposed');
});

test('reconnect refreshes current page data', () => {
  expect(source).toContain("new CustomEvent('ocp:refresh'");
});

test('blocked recovery copy names the actual exposure gate(s) and commands', () => {
  expect(source).toContain('blockedCopy(blockedGates)');
  expect(source).toContain("'master'");
  expect(source).toContain('Allow dashboard on remote surfaces');
  expect(source).toContain('ocproxy config set ui.expose true');
  expect(source).toContain('ocproxy config set ui.expose_tailscale true');
  expect(source).toContain('ocproxy config set ui.expose_cloudflared true');
  expect(source).toContain('body.gates');
});
