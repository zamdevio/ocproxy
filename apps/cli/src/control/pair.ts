import { createConfigStore, hasAdminToken, mintAdminToken } from '@ocproxy/core';
import type { CliContext } from '../types';

/** Dashboard admin token, shared by `ocproxy pair token` and `/api/pair/token`. */

export interface DashboardTokenStatus {
  configured: boolean;
  prefix: string | null;
}

export interface DashboardTokenMint {
  prefix: string;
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
  const minted = mintAdminToken(ctx.runtime);
  const token = custom ?? minted.token;
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  store.update((draft) => {
    draft.ui = {
      ...draft.ui,
      token_hash: ctx.runtime.crypto.sha256(token),
      token_prefix: token.slice(0, 12),
      token_expires_at: undefined,
      token: undefined,
    };
  });
  return { prefix: token.slice(0, 12), token: custom ? undefined : token, shown_once: !custom };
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
