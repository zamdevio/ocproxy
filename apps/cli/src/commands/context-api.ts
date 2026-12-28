import {
  CONTEXT_STRATEGIES,
  type ContextPatch,
  type ContextView,
  type TokenContextView,
  getContext,
  getTokenContext,
  listTokenContexts,
  resetContext,
  resetTokenContext,
  setContext,
  setTokenContext,
} from '../context-control';
import type { CliContext } from '../types';
import { control, json, readBody } from './api-util';

function globalView(ctx: CliContext, value: ContextView) {
  return {
    ...value,
    max_tokens: value.max_tokens ?? null,
    strategies: CONTEXT_STRATEGIES,
    overrides: listTokenContexts(ctx).map((item) => ({ token: item.token, override: item.override })),
  };
}

function tokenView(value: TokenContextView) {
  return {
    ...value,
    effective: { ...value.effective, max_tokens: value.effective.max_tokens ?? null },
    strategies: CONTEXT_STRATEGIES,
  };
}

/**
 * `/api/context`: the dashboard side of `ocproxy context`. `?token=NAME` reads or
 * writes that token's override instead of the global settings.
 * Returns null for paths it does not own.
 */
export async function handleContextApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  if (url.pathname !== '/api/context') return null;
  const token = url.searchParams.get('token');
  if (req.method === 'GET') {
    return control(() => json(200, token ? tokenView(getTokenContext(ctx, token)) : globalView(ctx, getContext(ctx))));
  }
  if (req.method === 'POST') {
    const patch = (await readBody(req)) as ContextPatch;
    return control(() =>
      json(
        200,
        token
          ? { ok: true, ...tokenView(setTokenContext(ctx, token, patch, 'dashboard')) }
          : { ok: true, ...globalView(ctx, setContext(ctx, patch, 'dashboard')) },
      ),
    );
  }
  if (req.method === 'DELETE') {
    return control(() =>
      json(
        200,
        token
          ? { ok: true, ...tokenView(resetTokenContext(ctx, token, 'dashboard')) }
          : { ok: true, ...globalView(ctx, resetContext(ctx, 'dashboard')) },
      ),
    );
  }
  return json(405, { error: 'method not allowed' });
}
