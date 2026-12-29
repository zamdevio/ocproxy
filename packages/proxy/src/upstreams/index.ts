import { anthropicAdapter } from './anthropic';
import { openaiCompatibleAdapter } from './compatible';
import { opencodeConsoleAdapter } from './console';
import { opencodeFreeAdapter } from './free';
import { opencodeGoAdapter } from './go';
import { googleAdapter } from './google';
import { openaiAdapter } from './openai';
import { FORMAT_PATHS, type UpstreamAdapter, type Wire } from './types';

const ADAPTERS: Record<string, UpstreamAdapter> = {
  [opencodeFreeAdapter.type]: opencodeFreeAdapter,
  [opencodeGoAdapter.type]: opencodeGoAdapter,
  [opencodeConsoleAdapter.type]: opencodeConsoleAdapter,
  [openaiAdapter.type]: openaiAdapter,
  [anthropicAdapter.type]: anthropicAdapter,
  [googleAdapter.type]: googleAdapter,
  [openaiCompatibleAdapter.type]: openaiCompatibleAdapter,
};

export function getUpstreamAdapter(type: string, nativeFormat?: Wire): UpstreamAdapter {
  const base = ADAPTERS[type] ?? openaiCompatibleAdapter;
  if (!nativeFormat || base.wire === nativeFormat) return base;
  return {
    ...base,
    wire: nativeFormat,
    buildUrl(ctx) {
      const root = (ctx.cfg.base_url ?? base.defaultBaseUrl ?? '') as string;
      const trimmed = root.replace(/\/+$/, '');
      const hasVersion = /\/(v\d+(?:beta)?)$/.test(trimmed);
      const path = FORMAT_PATHS[nativeFormat](
        String((ctx.cfg as { default_model?: string }).default_model ?? ''),
        hasVersion,
      );
      return new URL(trimmed + path);
    },
  };
}

export type { UpstreamAdapter } from './types';
