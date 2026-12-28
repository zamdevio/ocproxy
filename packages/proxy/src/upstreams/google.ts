import { genericUrl, modelsAt } from './shared';
import type { UpstreamAdapter } from './types';

const DEFAULT = 'https://generativelanguage.googleapis.com/v1beta';

export const googleAdapter: UpstreamAdapter = {
  type: 'google',
  wire: 'gemini',
  defaultBaseUrl: DEFAULT,
  buildUrl: (ctx) => genericUrl(ctx, DEFAULT),
  applyAuth(ctx, headers) {
    headers.delete('authorization');
    if (ctx.cfg.api_key) headers.set('x-goog-api-key', ctx.cfg.api_key);
  },
  modelsUrl: (ctx) => modelsAt(ctx),
  modelsHeaders: (ctx) => ({ 'x-goog-api-key': ctx.cfg.api_key ?? '', accept: 'application/json' }),
};
