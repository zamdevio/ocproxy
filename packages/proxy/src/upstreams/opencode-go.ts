import { baseUrl, bearer, joinUrl } from './shared';
import type { UpstreamAdapter } from './types';

const DEFAULT = 'https://opencode.ai/inference/go';

export const opencodeGoAdapter: UpstreamAdapter = {
  type: 'opencode-go',
  wire: 'openai',
  defaultBaseUrl: DEFAULT,
  buildUrl(ctx) {
    const root = baseUrl(ctx, DEFAULT) as string;
    return joinUrl(root, ctx.incomingPath);
  },
  applyAuth(ctx, headers) {
    if (ctx.cfg.api_key) headers.set('authorization', bearer(ctx.cfg.api_key));
    if (ctx.cfg.requires_session && ctx.cfg.session) headers.set('x-opencode-session', ctx.cfg.session);
  },
  modelsUrl(ctx) {
    const root = baseUrl(ctx, DEFAULT) as string;
    return `${root}/v1/models`;
  },
  modelsHeaders(ctx) {
    return { authorization: bearer(ctx.cfg.api_key), accept: 'application/json' };
  },
};
