import { baseUrl, bearer, joinUrl } from './shared';
import type { UpstreamAdapter } from './types';

const DEFAULT = 'https://opencode.ai/inference';

export const opencodeConsoleAdapter: UpstreamAdapter = {
  type: 'opencode-console',
  wire: 'openai',
  defaultBaseUrl: DEFAULT,
  buildUrl(ctx) {
    const root = baseUrl(ctx, DEFAULT) as string;
    return joinUrl(root, ctx.incomingPath);
  },
  applyAuth(ctx, headers) {
    if (ctx.cfg.api_key) headers.set('authorization', bearer(ctx.cfg.api_key));
  },
  modelsUrl(ctx) {
    const root = baseUrl(ctx, DEFAULT) as string;
    return `${root}/v1/models`;
  },
  modelsHeaders(ctx) {
    return { authorization: bearer(ctx.cfg.api_key), accept: 'application/json' };
  },
};
