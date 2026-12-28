import { createConfigStore } from '@ocproxy/core';
import { ControlError } from './control';
import type { CliContext } from './types';

/**
 * Egress allowlist (`config.egress`), shared by `ocproxy egress`,
 * `POST /api/egress`, and the Egress Endpoints page. An empty allowlist is
 * stored as `"direct"` (all traffic goes direct); a bare `"direct"` presents
 * as `[]`. Nothing here prints or exits.
 */

const PROBE_URL = 'https://opencode.ai/zen/v1/models';

export interface EgressProbe {
  name: string;
  reachable: boolean;
  status: number | null;
  latency_ms: number;
  error?: string;
}

export function listEgress(ctx: CliContext): string[] {
  const raw = (createConfigStore(ctx.configFile, ctx.runtime).read().egress ?? 'direct')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (raw.length === 0 || (raw.length === 1 && raw[0] === 'direct')) return [];
  return raw;
}

function save(ctx: CliContext, list: string[]): string[] {
  createConfigStore(ctx.configFile, ctx.runtime).update((draft) => {
    draft.egress = list.length ? list.join(',') : 'direct';
  });
  return listEgress(ctx);
}

function checkUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new ControlError('url is required');
  return value.trim();
}

/** Drops `"direct"` from an allowlist: mixing it with targets is meaningless. */
function normalize(target: string): string {
  return target === 'direct' ? '' : target;
}

export function addEgress(ctx: CliContext, url: unknown, actor: 'cli' | 'dashboard'): string[] {
  const target = normalize(checkUrl(url));
  if (!target) throw new ControlError('url is required');
  const list = listEgress(ctx);
  if (list.includes(target)) throw new ControlError(`already present: ${target}`);
  return save(ctx, [...list, target]);
}

export function removeEgress(ctx: CliContext, url: unknown, actor: 'cli' | 'dashboard'): string[] {
  const target = checkUrl(url);
  return save(
    ctx,
    listEgress(ctx).filter((value) => value !== target),
  );
}

/** Replace one target in place (the dashboard's edit action). */
export function replaceEgress(ctx: CliContext, from: unknown, to: unknown, actor: 'cli' | 'dashboard'): string[] {
  const oldTarget = checkUrl(from);
  const newTarget = normalize(checkUrl(to));
  if (!newTarget) throw new ControlError('replace.to is required');
  const list = listEgress(ctx);
  const idx = list.indexOf(oldTarget);
  if (idx < 0) throw new ControlError('url not found');
  if (newTarget !== oldTarget && list.includes(newTarget)) throw new ControlError('already present');
  const next = [...list];
  next[idx] = newTarget;
  return save(ctx, next);
}

/** Empty allowlist = direct. */
export function resetEgress(ctx: CliContext, actor: 'cli' | 'dashboard'): string[] {
  return save(ctx, []);
}

/** One probe per target; `direct` goes through plain fetch. Failures are returned, not thrown. */
export async function probeEgress(ctx: CliContext, url?: string): Promise<EgressProbe[]> {
  const list = listEgress(ctx);
  const targets = url?.trim() ? [url.trim()] : list.length ? list : ['direct'];
  const probed: EgressProbe[] = [];
  for (const target of targets) {
    const started = ctx.runtime.system.now();
    try {
      const res =
        target !== 'direct' && ctx.runtime.network.fetchViaProxy
          ? await ctx.runtime.network.fetchViaProxy(PROBE_URL, { signal: AbortSignal.timeout(10_000) }, target)
          : await ctx.runtime.network.fetch(PROBE_URL, { signal: AbortSignal.timeout(10_000) });
      probed.push({
        name: target,
        reachable: res.ok,
        status: res.status,
        latency_ms: ctx.runtime.system.now() - started,
      });
    } catch (e) {
      probed.push({
        name: target,
        reachable: false,
        status: null,
        latency_ms: ctx.runtime.system.now() - started,
        error: String((e as Error).message),
      });
    }
  }
  return probed;
}
