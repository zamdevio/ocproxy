import { createConfigStore, loadConfig } from '@ocproxy/core';

import { ControlError } from './control';
import type { CliContext } from './types';

function failoverFileWithPaths(ctx: CliContext): string {
  return ctx.runtime.path.join(ctx.paths.data, 'failover.json');
}

/** Failover settings shared by `ocproxy failover` and `POST /api/failover`. */
export interface FailoverView {
  enabled: boolean;
  max_retries: number;
}

export function getFailover(ctx: CliContext): FailoverView {
  return (
    loadConfig(ctx.configFile, ctx.runtime, failoverFileWithPaths(ctx)).failover ?? { enabled: true, max_retries: 3 }
  );
}

export function setFailover(ctx: CliContext, patch: { enabled?: boolean; max_retries?: number }): FailoverView {
  if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') {
    throw new ControlError('enabled must be a boolean');
  }
  if (
    patch.max_retries !== undefined &&
    (!Number.isInteger(patch.max_retries) || patch.max_retries < 1 || patch.max_retries > 20)
  ) {
    throw new ControlError('max_retries must be an integer between 1 and 20');
  }
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  store.update((draft) => {
    draft.failover = { ...getFailover(ctx), ...patch };
  });
  return getFailover(ctx);
}
