import type { Config, UpstreamConfig } from '@ocproxy/core';

/** Wire protocol spoken by an upstream. */
export type Wire = 'openai' | 'anthropic' | 'google';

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
