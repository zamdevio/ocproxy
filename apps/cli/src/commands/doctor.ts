import { loadConfig } from '@ocproxy/core';
import { cloudflaredVersion, tailscaleIp } from '@ocproxy/expose';
import { ok, print, warn } from '../output';
import type { CliContext } from '../types';

export async function doctorCommand(ctx: CliContext): Promise<void> {
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];

  try {
    loadConfig(ctx.configFile, ctx.runtime);
    checks.push({ name: 'config', ok: true, detail: ctx.configFile });
  } catch (e) {
    checks.push({ name: 'config', ok: false, detail: String((e as Error).message) });
  }

  const cf = await cloudflaredVersion(ctx.runtime.process);
  checks.push({ name: 'cloudflared', ok: cf !== null, detail: cf ?? 'not found (optional)' });

  const ts = await tailscaleIp(ctx.runtime.process);
  checks.push({ name: 'tailscale', ok: ts !== null, detail: ts ?? 'not found (optional)' });

  if (ctx.opts.json) {
    print({ checks }, ctx.opts);
  } else {
    for (const check of checks) {
      if (check.ok) ok(`${check.name}: ${check.detail}`, ctx.opts);
      else warn(`${check.name}: ${check.detail}`);
    }
  }
}
