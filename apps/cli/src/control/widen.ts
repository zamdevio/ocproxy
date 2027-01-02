import { createConfigStore } from '@ocproxy/core';
import { interactive, promptYes } from '../prompt';
import { isRunning, readService, startService, stopService } from '../service/services';
import { currentTailnetIp, isTailnetAddress } from '../tailnet';
import type { CliContext } from '../types';

/**
 * Outcome of a confirmed host widening (or a decline / no-op).
 * `changed` is true only when config was rewritten.
 */
export interface WidenOutcome {
  changed: boolean;
  /** config host before the call (null when the key was unset). */
  from: string | null;
  /** config host after the call. */
  to: string | null;
  /** human-readable reason when `changed` is false. */
  declined?: 'already-wide' | 'user-declined' | 'non-interactive' | 'no-restart' | 'tailscale-unavailable';
  /** the fresh service record after the restart, when one happened. */
  restarted: boolean;
}

export function configHostOf(ctx: CliContext): string {
  try {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    const raw = store.get('host');
    return typeof raw === 'string' && raw.trim() !== '' ? raw : '127.0.0.1';
  } catch {
    return '127.0.0.1';
  }
}

/**
 * Decide whether a widen is even meaningful for this machine: the running
 * record must differ from the requested host (otherwise nothing to do).
 */
export function widenNeeded(ctx: CliContext, target: string): boolean {
  const record = readService(ctx, 'proxy');
  return configHostOf(ctx) !== target || (Boolean(record) && record?.host !== target);
}

/**
 * Bind the listen address to the current tailnet IP only after an explicit
 * confirmation. Loopback stays available as a companion listener.
 *
 * Writes `host` in config (persisting the choice), then restarts the running
 * proxy so the new bind takes effect. Confirmation comes from a TTY prompt;
 * `assumeYes` (--yes) accepts without prompting, `assumeNo` (--no) declines
 * informationally, and a non-interactive run declines rather than surprising.
 * `restart: false` writes config only and lets the next start pick it up.
 *
 * Exported for `pair --widen`; the dashboard drives the same decision through
 * POST /api/tailscale { action: 'widen' }.
 */
export async function widenHost(
  ctx: CliContext,
  opts: {
    assumeYes?: boolean;
    assumeNo?: boolean;
    restart?: boolean;
    /** Shown in the prompt preamble so the user knows who is asking. */
    reason?: string;
  } = {},
): Promise<WidenOutcome> {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const fromRaw = store.get('host');
  const from = typeof fromRaw === 'string' && fromRaw.trim() !== '' ? fromRaw : null;
  const target = await currentTailnetIp(ctx.runtime.process);
  if (!target) {
    return { changed: false, from, to: null, declined: 'tailscale-unavailable', restarted: false };
  }
  if (from === target) {
    return { changed: false, from, to: target, declined: 'already-wide', restarted: false };
  }

  const restartWanted = opts.restart ?? true;
  if (!interactive() && !opts.assumeYes) {
    return { changed: false, from, to: target, declined: 'non-interactive', restarted: false };
  }
  if (opts.assumeNo) {
    return { changed: false, from, to: target, declined: 'user-declined', restarted: false };
  }
  if (!opts.assumeYes) {
    const preamble = opts.reason
      ? `${opts.reason}\nBind the listen address to the tailnet IP ${target} only (writes host in config, restarts the proxy)?`
      : `Bind the listen address to the tailnet IP ${target} only (writes host in config, restarts the proxy)?`;
    if (!(await promptYes(preamble))) {
      return { changed: false, from, to: target, declined: 'user-declined', restarted: false };
    }
  }

  store.set('host', target);

  let restarted = false;
  const record = readService(ctx, 'proxy');
  if (restartWanted && isRunning(ctx, record)) {
    await stopService(ctx, 'proxy');
    await startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort: record?.port ?? 7410,
      host: target,
      bindReason: 'flag',
      configFile: ctx.configFile,
      exactPort: true,
    });
    restarted = true;
  }
  return { changed: true, from, to: target, restarted };
}

export interface TailnetRefreshOutcome {
  changed: boolean;
  from: string | null;
  to: string | null;
  restarted: boolean;
  unavailable: boolean;
}

/**
 * A persisted tailnet-IP bind follows re-auth: when Tailscale assigns a new
 * address, update `host` and (when asked) restart a running proxy on it.
 */
export async function refreshTailnetBind(
  ctx: CliContext,
  opts: { restart?: boolean } = {},
): Promise<TailnetRefreshOutcome> {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const fromRaw = store.get('host');
  const from = typeof fromRaw === 'string' && fromRaw.trim() !== '' ? fromRaw.trim() : null;
  if (!from || !isTailnetAddress(from)) {
    return { changed: false, from, to: from, restarted: false, unavailable: false };
  }
  const current = await currentTailnetIp(ctx.runtime.process);
  if (!current) {
    return { changed: false, from, to: null, restarted: false, unavailable: true };
  }
  if (current === from) {
    return { changed: false, from, to: current, restarted: false, unavailable: false };
  }
  store.set('host', current);
  let restarted = false;
  const record = readService(ctx, 'proxy');
  if ((opts.restart ?? true) && isRunning(ctx, record)) {
    await stopService(ctx, 'proxy');
    await startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort: record.port ?? 7410,
      host: current,
      configFile: ctx.configFile,
      exactPort: true,
    });
    restarted = true;
  }
  return { changed: true, from, to: current, restarted, unavailable: false };
}

/** Narrow the bind back to loopback (pairs with `widenHost`). */
export async function narrowHost(ctx: CliContext, opts: { restart?: boolean } = {}): Promise<WidenOutcome> {
  const target = '127.0.0.1';
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const fromRaw = store.get('host');
  const from = typeof fromRaw === 'string' && fromRaw.trim() !== '' ? fromRaw : null;
  if (from === target) {
    return { changed: false, from, to: target, declined: 'already-wide', restarted: false };
  }
  store.set('host', target);
  let restarted = false;
  const record = readService(ctx, 'proxy');
  if ((opts.restart ?? true) && isRunning(ctx, record)) {
    await stopService(ctx, 'proxy');
    await startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort: record?.port ?? 7410,
      host: target,
      configFile: ctx.configFile,
      exactPort: true,
    });
    restarted = true;
  }
  return { changed: true, from, to: target, restarted };
}
