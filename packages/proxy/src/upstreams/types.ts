import type { Config, UpstreamConfig } from '@ocproxy/core';

/** Wire protocol spoken by an upstream. */
export type Wire = 'openai' | 'anthropic' | 'gemini';

export interface AdapterContext {
  cfg: UpstreamConfig;
  config: Config;
  protocol: string;
  incomingPath: string;
  now: number;
}

export interface UpstreamAdapter {
  type: string;
  wire: Wire;
  defaultBaseUrl?: string;
  buildUrl(ctx: AdapterContext): URL;
  applyAuth(ctx: AdapterContext, headers: Headers): void;
  modelsUrl(ctx: AdapterContext): string | null;
  modelsHeaders(ctx: AdapterContext): Record<string, string>;
}

/** Endpoint paths used when an upstream speaks a format natively (Mode 1). */
/** Forced format paths for multi-format upstreams. The `/v1` prefix is owned
 * by `base_url` when configured (e.g. `.../v1`); adapters with a bare root
 * include it here. */
export const FORMAT_PATHS: Record<Wire, (model?: string, hasVersion?: boolean, stream?: boolean) => string> = {
  openai: (_model, hasVersion, stream) => `${hasVersion ? '' : '/v1'}/chat/completions${stream ? '?stream=1' : ''}`,
  anthropic: (_model, hasVersion) => `${hasVersion ? '' : '/v1'}/messages`,
  gemini: (model, hasVersion, stream) =>
    `${hasVersion ? '' : '/v1beta'}/models/${encodeURIComponent(model ?? '')}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`,
};
