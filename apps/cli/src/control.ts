import { fail } from './output';
import type { CliContext } from './types';

/**
 * Failure from a control module (tunnel, tailscale) shared by the CLI and the
 * dashboard API. The CLI turns it into `fail`; the long-running service
 * answers 400 instead of exiting.
 */
export class ControlError extends Error {}

/** Run a control step; its `ControlError` becomes a CLI failure. */
export async function controlOrFail<T>(ctx: CliContext, work: () => T | Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof ControlError) fail(e.message, ctx.opts);
    throw e;
  }
}
