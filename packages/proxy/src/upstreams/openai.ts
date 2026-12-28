import { bearer, genericUrl, modelsAt } from './shared';
import type { UpstreamAdapter } from './types';

const DEFAULT = 'https://api.openai.com/v1';

export const openaiAdapter: UpstreamAdapter = {
  type: 'openai',
  wire: 'openai',
  defaultBaseUrl: DEFAULT,
  buildUrl: (ctx) => genericUrl(ctx, DEFAULT),
  applyAuth(ctx, headers) {
    if (ctx.cfg.api_key) headers.set('authorization', bearer(ctx.cfg.api_key));
  },
  modelsUrl: (ctx) => modelsAt(ctx),
  modelsHeaders: (ctx) => ({ authorization: bearer(ctx.cfg.api_key), accept: 'application/json' }),
};
