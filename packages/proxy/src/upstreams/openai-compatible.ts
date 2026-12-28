import { bearer, genericUrl, modelsAt } from './shared';
import type { UpstreamAdapter } from './types';

export const openaiCompatibleAdapter: UpstreamAdapter = {
  type: 'openai-compatible',
  wire: 'openai',
  buildUrl: (ctx) => genericUrl(ctx),
  applyAuth(ctx, headers) {
    if (ctx.cfg.api_key) headers.set('authorization', bearer(ctx.cfg.api_key));
  },
  modelsUrl: (ctx) => modelsAt(ctx),
  modelsHeaders: (ctx) => ({ authorization: bearer(ctx.cfg.api_key), accept: 'application/json' }),
};
