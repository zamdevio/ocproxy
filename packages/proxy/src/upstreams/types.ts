import type { Config, UpstreamConfig } from '@ocproxy/core';

export interface AdapterContext {
  cfg: UpstreamConfig;
  config: Config;
  protocol: string;
  incomingPath: string;
  now: number;
}

export interface UpstreamAdapter {
  type: string;
  defaultBaseUrl?: string;
  buildUrl(ctx: AdapterContext): URL;
  applyAuth(ctx: AdapterContext, headers: Headers): void;
  modelsUrl(ctx: AdapterContext): string | null;
  modelsHeaders(ctx: AdapterContext): Record<string, string>;
}
