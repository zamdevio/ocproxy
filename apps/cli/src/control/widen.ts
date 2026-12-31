import { createConfigStore } from '@ocproxy/core';
import { ControlError } from '.';
import { interactive, promptYes } from '../prompt';
import { type BindReason, isRunning, readService, startService, stopService } from '../service/services';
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
  const to = target;

  if (from === to) {
    return { changed: false, from, to, declined: 'already-wide', restarted: false };
  }

  const restartWanted = opts.restart ?? true;
  if (!interactive() && !opts.assumeYes) {
    return {
      changed: false,
      from,
      to,
      declined: 'non-interactive',
      restarted: false,
    };
  }
  if (opts.assumeNo) {
    return { changed: false, from, to, declined: 'user-declined', restarted: false };
  }
  if (!opts.assumeYes) {
    const preamble = opts.reason
      ? `${opts.reason}\nWiden the listen address to 0.0.0.0 (writes host in config, restarts the proxy)?`
      : 'Widen the listen address to 0.0.0.0 (writes host in config, restarts the proxy)?';
    const approved = await promptYes(preamble);
    if (!approved) {
      return {
        changed: false,
        from,
        to,
        declined: 'user-declined',
        restarted: false,
      };
    }
  }

  store.set('host', to);

  let restarted = false;
  const record = readService(ctx, 'proxy');
  if (restartWanted && isRunning(ctx, record)) {
    await stopService(ctx, 'proxy');
    await startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort: record?.port ?? 7410,
      host: to,
      bindReason: 'flag' satisfies BindReason,
      configFile: ctx.configFile,
      exactPort: true,
    });
    restarted = true;
  }
  return { changed: true, from, to, restarted };
}

/** Narrow the bind back to loopback (used by the web card + tailscale off). */
export async function narrowHost(ctx: CliContext): Promise<WidenOutcome> {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const fromRaw = store.get('host');
  const from = typeof fromRaw === 'string' && fromRaw.trim() !== '' ? fromRaw : null;
  const to = '127.0.0.1';
  if (from === to) {
    return { changed: false, from, to, declined: 'already-wide', restarted: false };
  }
  store.set('host', to);
  const record = readService(ctx, 'proxy');
  let restarted = false;
  if (isRunning(ctx, record)) {
    await stopService(ctx, 'proxy');
    await startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort: record?.port ?? 7410,
      host: to,
      configFile: ctx.configFile,
      exactPort: true,
    });
    restarted = true;
  }
  return { changed: true, from, to, restarted };
}

/** Guard for control-API paths so a bad transport doesn't leak internals. */
export function widenControlError(e: unknown): ControlError {
  if (e instanceof ControlError) return e;
  return new ControlError(String((e as Error).message));
}
