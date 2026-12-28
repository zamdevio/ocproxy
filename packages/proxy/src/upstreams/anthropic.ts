import { genericUrl, modelsAt } from './shared';
import type { UpstreamAdapter } from './types';

const DEFAULT = 'https://api.anthropic.com/v1';

export const anthropicAdapter: UpstreamAdapter = {
  type: 'anthropic',
  wire: 'anthropic',
  defaultBaseUrl: DEFAULT,
  buildUrl: (ctx) => genericUrl(ctx, DEFAULT),
  applyAuth(ctx, headers) {
    headers.delete('authorization');
    if (ctx.cfg.api_key) headers.set('x-api-key', ctx.cfg.api_key);
    headers.set('anthropic-version', '2023-06-01');
  },
  modelsUrl: (ctx) => modelsAt(ctx),
  modelsHeaders: (ctx) => ({
    'x-api-key': ctx.cfg.api_key ?? '',
    'anthropic-version': '2023-06-01',
    accept: 'application/json',
  }),
};
