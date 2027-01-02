import { anthropicAdapter } from './anthropic';
import { openaiCompatibleAdapter } from './compatible';
import { opencodeConsoleAdapter } from './console';
import { opencodeFreeAdapter } from './free';
import { opencodeGoAdapter } from './go';
import { googleAdapter } from './google';
import { openaiAdapter } from './openai';
import { baseUrl, bearer, genericUrl } from './shared';
import { type AdapterContext, FORMAT_PATHS, type UpstreamAdapter, type Wire } from './types';

/**
 * Effective base URL for the ctx wire: `formats[].base_url` (matched on the
 * protocol) else the provider-wide `base_url`, else the adapter default.
 */
function wireBaseUrl(ctx: AdapterContext, fallback?: string): string | null {
  return baseUrl(ctx, fallback);
}

/** Auth and protocol headers follow the target wire, not the adapter's native type. */
export function applyWireAuth(wire: Wire, ctx: AdapterContext, headers: Headers): void {
  if (wire === 'anthropic') {
    headers.delete('authorization');
    headers.delete('x-goog-api-key');
    if (ctx.cfg.api_key) headers.set('x-api-key', ctx.cfg.api_key);
    if (!headers.has('anthropic-version')) headers.set('anthropic-version', '2023-06-01');
    return;
  }
  if (wire === 'gemini') {
    headers.delete('authorization');
    headers.delete('x-api-key');
    if (ctx.cfg.api_key) headers.set('x-goog-api-key', ctx.cfg.api_key);
    return;
  }
  headers.delete('x-api-key');
  headers.delete('x-goog-api-key');
  headers.delete('anthropic-version');
  headers.delete('anthropic-beta');
  if (ctx.cfg.api_key) headers.set('authorization', bearer(ctx.cfg.api_key));
}

const ADAPTERS: Record<string, UpstreamAdapter> = {
  [opencodeFreeAdapter.type]: opencodeFreeAdapter,
  [opencodeGoAdapter.type]: opencodeGoAdapter,
  [opencodeConsoleAdapter.type]: opencodeConsoleAdapter,
  [openaiAdapter.type]: openaiAdapter,
  [anthropicAdapter.type]: anthropicAdapter,
  [googleAdapter.type]: googleAdapter,
  [openaiCompatibleAdapter.type]: openaiCompatibleAdapter,
  // Legacy spelling kept resolving after the schema 7 rename: an unmigrated
  // config or an explicitly-set old type behaves identically to 'openai'.
  'openai-compatible': openaiCompatibleAdapter,
};

export function getUpstreamAdapter(type: string, nativeFormat?: Wire, stream = false): UpstreamAdapter {
  const base = ADAPTERS[type] ?? openaiCompatibleAdapter;
  if (!nativeFormat || base.wire === nativeFormat) {
    if (!stream || nativeFormat !== 'gemini') return base;
    return {
      ...base,
      buildUrl(ctx) {
        const root = (wireBaseUrl(ctx, base.defaultBaseUrl) ?? '') as string;
        const trimmed = root.replace(/\/+$/, '');
        const hasVersion = /\/(v\d+(?:beta)?)$/.test(trimmed);
        const rawModel = ctx.incomingPath.match(/\/models\/([^/:]+)/)?.[1];
        let model = rawModel !== undefined ? rawModel : ((ctx.cfg as { default_model?: string }).default_model ?? '');
        if (rawModel !== undefined) {
          try {
            model = decodeURIComponent(rawModel);
          } catch {
            model = rawModel;
          }
        }
        const path = FORMAT_PATHS.gemini(model, hasVersion, true);
        return new URL(trimmed + path);
      },
    };
  }
  return {
    ...base,
    wire: nativeFormat,
    buildUrl(ctx) {
      if (ctx.incomingPath) return genericUrl(ctx, base.defaultBaseUrl);
      const root = (wireBaseUrl(ctx, base.defaultBaseUrl) ?? '') as string;
      const trimmed = root.replace(/\/+$/, '');
      const hasVersion = /\/(v\d+(?:beta)?)$/.test(trimmed);
      const path = FORMAT_PATHS[nativeFormat](
        String((ctx.cfg as { default_model?: string }).default_model ?? ''),
        hasVersion,
        stream,
      );
      return new URL(trimmed + path);
    },
    applyAuth(ctx, headers) {
      base.applyAuth(ctx, headers);
      applyWireAuth(nativeFormat, ctx, headers);
    },
  };
}

export type { UpstreamAdapter } from './types';
