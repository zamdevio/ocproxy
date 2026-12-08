import { anthropicAdapter } from './anthropic';
import { googleAdapter } from './google';
import { openaiAdapter } from './openai';
import { openaiCompatibleAdapter } from './openai-compatible';
import { opencodeConsoleAdapter } from './opencode-console';
import { opencodeFreeAdapter } from './opencode-free';
import { opencodeGoAdapter } from './opencode-go';
import type { UpstreamAdapter } from './types';

const ADAPTERS: Record<string, UpstreamAdapter> = {
  [opencodeFreeAdapter.type]: opencodeFreeAdapter,
  [opencodeGoAdapter.type]: opencodeGoAdapter,
  [opencodeConsoleAdapter.type]: opencodeConsoleAdapter,
  [openaiAdapter.type]: openaiAdapter,
  [anthropicAdapter.type]: anthropicAdapter,
  [googleAdapter.type]: googleAdapter,
  [openaiCompatibleAdapter.type]: openaiCompatibleAdapter,
};

export function getUpstreamAdapter(type: string): UpstreamAdapter {
  return ADAPTERS[type] ?? openaiCompatibleAdapter;
}

export type { UpstreamAdapter } from './types';
