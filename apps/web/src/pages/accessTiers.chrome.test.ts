import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const read = (name: string) => fs.readFileSync(path.join(import.meta.dir, name), 'utf8');

test('providers and tokens pages gate primary create controls with a reason dialog', () => {
  const providers = read('Providers.tsx');
  expect(providers).toContain("access.can('manage-upstreams')");
  expect(providers).toContain('<DisabledReason');
  expect(providers).toContain('disabled={!canUpstreams}');

  const tokens = read('Tokens.tsx');
  expect(tokens).toContain("access.can('manage-tokens')");
  expect(tokens).toContain('<DisabledReason');
  expect(tokens).toContain('disabled={!canTokens}');
});

test('tunnel and tailscale pages gate exposure controls with a reason dialog', () => {
  const tunnel = read('Tunnel.tsx');
  expect(tunnel).toContain("access.can('manage-exposure')");
  expect(tunnel).toContain('<DisabledReason');
  expect(tunnel).toContain('!canExposure');

  const tailscale = read('Tailscale.tsx');
  expect(tailscale).toContain("access.can('manage-exposure')");
  expect(tailscale).toContain('<DisabledReason');
  expect(tailscale).toContain('!canExposure');
});

test('pairing token controls are gated by manage-tokens, not local-only', () => {
  const pairing = read('Pairing.tsx');
  expect(pairing).toContain("access.can('manage-tokens')");
  expect(pairing).toContain('disabled={busy || !canTokens}');
  expect(pairing).toContain('<DisabledReason');
});
