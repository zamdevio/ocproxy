import type { FormatType } from '@ocproxy/core';
import { anthropicCodec } from './anthropic-wire';
import type { EncodeOptions, StreamEvent } from './events';
import { geminiCodec } from './gemini-wire';
import { openaiCodec } from './openai-wire';

/** One codec pair per wire format; any decode format feeds any encode format. */
export interface ProviderCodec {
  decode(format: FormatType, raw: string, contentType?: string): StreamEvent[];
  encode(format: FormatType, events: StreamEvent[], opts: EncodeOptions): string;
}

const CODECS: Record<FormatType, ProviderCodec> = {
  openai: openaiCodec,
  anthropic: anthropicCodec,
  gemini: geminiCodec,
};

export function getProviderCodec(format: FormatType): ProviderCodec {
  return CODECS[format];
}

/** Decode any declared wire format into neutral stream events. */
export function decode(format: FormatType, raw: string, contentType?: string): StreamEvent[] {
  return getProviderCodec(format).decode(format, raw, contentType);
}

/** Encode neutral stream events into any declared wire format. */
export function encode(format: FormatType, events: StreamEvent[], opts: EncodeOptions): string {
  return getProviderCodec(format).encode(format, events, opts);
}
