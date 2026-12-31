import { createConfigStore } from '@ocproxy/core';
import { interactive, promptYes } from '../prompt';
import { isRunning, readService, startService, stopService } from '../service/services';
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
  declined?: 'already-wide' | 'user-declined' | 'non-interactive' | 'no-restart';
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
export function widenNeeded(ctx: CliContext, target: '0.0.0.0'): boolean {
  const record = readService(ctx, 'proxy');
  return configHostOf(ctx) !== target || (Boolean(record) && record?.host !== target);
}

/**
 * Widen the listen address to `0.0.0.0` after an explicit confirmation.
 *
 * Writes `host` in config (persisting the choice), then restarts the running
 * proxy so the new bind takes effect. Confirmation comes from a TTY prompt;
 * `assumeYes` (--yes) accepts without prompting, `assumeNo` (--no) declines
 * informationally, and a non-interactive run declines rather than surprising.
 * `restart: false` writes config only and lets the next start pick it up.
 *
 * Exported for `pair --widen` (next slice); the dashboard drives the same
 * decision through POST /api/tailscale { action: 'widen' }.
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
  const target = '0.0.0.0';
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const fromRaw = store.get('host');
  const from = typeof fromRaw === 'string' && fromRaw.trim() !== '' ? fromRaw : null;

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
      ? `${opts.reason}\nWiden the listen address to 0.0.0.0 (writes host in config, restarts the proxy)?`
      : 'Widen the listen address to 0.0.0.0 (writes host in config, restarts the proxy)?';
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
