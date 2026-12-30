import { createConfigStore, hasAdminToken, mintAdminToken } from '@ocproxy/core';
import { ControlError } from '../control';
import type { CliContext } from '../types';

/** Dashboard admin token, shared by `ocproxy pair token` and `/api/pair/token`. */

const CUSTOM_DASHBOARD_TOKEN_MIN = 16;

export interface DashboardTokenStatus {
  configured: boolean;
  prefix: string | null;
}

export interface DashboardTokenMint {
  prefix: string | null;
  token?: string;
  shown_once: boolean;
}

export function dashboardTokenStatus(ctx: CliContext): DashboardTokenStatus {
  const cfg = createConfigStore(ctx.configFile, ctx.runtime).read();
  return {
    configured: hasAdminToken(cfg),
    prefix: cfg.ui?.token_prefix ?? null,
  };
}

export function setDashboardToken(ctx: CliContext, provided?: string | null): DashboardTokenMint {
  const custom = typeof provided === 'string' && provided ? provided : null;
  if (custom !== null && custom.length < CUSTOM_DASHBOARD_TOKEN_MIN) {
    throw new ControlError(`custom dashboard token must be at least ${CUSTOM_DASHBOARD_TOKEN_MIN} characters`);
  }
  const minted = mintAdminToken(ctx.runtime);
  const token = custom ?? minted.token;
  const prefix = custom ? undefined : token.slice(0, 12);
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  store.update((draft) => {
    draft.ui = {
      ...draft.ui,
      token_hash: ctx.runtime.crypto.sha256(token),
      token_prefix: prefix,
      token_expires_at: undefined,
      token: undefined,
    };
  });
  return { prefix: prefix ?? null, token: custom ? undefined : token, shown_once: !custom };
}

export function clearDashboardToken(ctx: CliContext): DashboardTokenStatus {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  store.update((draft) => {
    if (!draft.ui) return;
    draft.ui.token_hash = undefined;
    draft.ui.token_prefix = undefined;
    draft.ui.token = undefined;
    draft.ui.token_expires_at = undefined;
  });
  return dashboardTokenStatus(ctx);
}
