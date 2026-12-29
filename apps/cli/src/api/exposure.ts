import { cloudflaredAvailable, createConfigStore, tailscaleIp } from '@ocproxy/core';
import { tunnelState } from '../tunnel/control';
import type { CliContext } from '../types';
import type { ApiHooks } from './hooks';
import { json } from './util';

/**
 * `/api/expose`: the exposure mode overview. Tunnel and tailscale writes live
 * in `tunnel.ts` and `tailscale.ts`, sharing control with the CLI.
 */
export async function handleExposureApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  _hooks: ApiHooks,
): Promise<Response | null> {
  const path = url.pathname;

  if (path === '/api/expose') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (req.method === 'GET') {
      const mode = store.read().expose?.mode ?? 'local';
      const tailscale = await tailscaleIp(ctx.runtime.process);
      const cloudflared = await cloudflaredAvailable(ctx.runtime.process);
      const state = tunnelState(ctx);
      return json(200, {
        mode,
        tailscale,
        cloudflared,
        tunnel: { running: state.running, url: state.running ? state.url : null, mode: state.mode },
      });
    }
    if (req.method === 'POST') {
      return json(200, { ok: true, note: 'reachability is chosen by pair --remote, tunnel, and tailscale' });
    }
    return json(405, { error: 'method not allowed' });
  }

  return null;
}
