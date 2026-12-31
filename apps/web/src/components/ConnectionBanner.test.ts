import { describe, expect, test } from 'bun:test';

// The banner is UI-over-window state; pin the contract by source, as the other
// chrome tests in this package do.
const source = await Bun.file(new URL('./ConnectionBanner.tsx', import.meta.url)).text();

describe('ConnectionBanner blocked surface', () => {
  test('listens for ocp:blocked as well as offline/online', () => {
    expect(source).toContain("addEventListener('ocp:blocked'");
    expect(source).toContain("addEventListener('ocp:offline'");
    expect(source).toContain("removeEventListener('ocp:blocked'");
  });

  test('blocked copy names the exact settings toggles and local command', () => {
    expect(source).toContain('Dashboard on public tunnels');
    expect(source).toContain('Dashboard on cloudflared');
    expect(source).toContain('Dashboard on tailscale');
    expect(source).toContain('ui.expose_cloudflared true');
    expect(source).toContain('ui.expose_tailscale true');
    expect(source).toContain('ui.expose true');
  });

  test('blocked card notes the data plane stays available and polls for recovery', () => {
    expect(source).toContain('still answers');
    expect(source).toContain('4000');
    expect(source).toContain('dashboard_not_exposed');
  });

  test('offline copy unchanged', () => {
    expect(source).toContain('The local dashboard cannot reach ocproxy');
    expect(source).toContain('The Cloudflare tunnel is not answering');
    expect(source).toContain('Tailscale serve is not answering');
  });
});
