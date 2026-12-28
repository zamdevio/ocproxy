import { estimateTokens } from '../context';
import type { Wire } from '../upstreams/types';
import { decodeAnthropic, encodeAnthropic } from './anthropic-wire';
import { anthropicErrorBody } from './errors';
import type { StreamEvent } from './events';
import { decodeOpenai, encodeOpenai } from './openai-wire';
import { type RequestTranslation, anthropicToOpenai } from './request-anthropic-openai';

export type ClientProtocol = 'openai' | 'anthropic' | 'google';

export type TranslationPlan =
  | { kind: 'native' }
  | { kind: 'translate'; from: ClientProtocol; to: Wire }
  | { kind: 'mismatch'; client: ClientProtocol; upstream: Wire };

export function planTranslation(client: ClientProtocol, wire: Wire): TranslationPlan {
  if (client === wire) return { kind: 'native' };
  if (client === 'google' || wire === 'google') return { kind: 'mismatch', client, upstream: wire };
  return { kind: 'translate', from: client, to: wire };
}

export type TranslationResult = {
  body: string;
  contentType: string;
  dropped: string[];
};

/** Translate an Anthropic Messages request body to the OpenAI wire. */
export function translateRequest(
  client: ClientProtocol,
  wire: Wire,
  body: Record<string, unknown>,
  opts?: { stream?: boolean },
): RequestTranslation {
  if (client === 'anthropic' && wire === 'openai') return anthropicToOpenai(body, opts);
  throw new Error(`unsupported request translation ${client}>${wire}`);
}

/** Estimate input tokens for the Anthropic `message_start` event. */
export function estimateRequestTokens(body: Record<string, unknown>, dropped: string[]): number {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const system = body.system;
  const rows = [...messages, ...tools, ...(system ? [system] : [])];
  return estimateTokens(rows) + dropped.length;
}

/** Decode an upstream body to events, then encode for the client protocol. */
export function translateResponse(
  from: Wire,
  to: ClientProtocol,
  body: string,
  contentType: string,
  opts: { stream: boolean; inputTokens: number; includeUsage?: boolean },
): TranslationResult {
  let events: StreamEvent[];
  if (from === 'openai' && to === 'anthropic') events = decodeOpenai(body, contentType);
  else if (from === 'anthropic' && to === 'openai') events = decodeAnthropic(body);
  else throw new Error(`unsupported response translation ${from}>${to}`);

  if (to === 'anthropic') {
    return {
      body: encodeAnthropic(events, { stream: opts.stream, inputTokens: opts.inputTokens }),
      contentType: opts.stream ? 'text/event-stream' : 'application/json',
      dropped: [],
    };
  }
  return {
    body: encodeOpenai(events, { stream: opts.stream, includeUsage: opts.includeUsage }),
    contentType: opts.stream ? 'text/event-stream' : 'application/json',
    dropped: [],
  };
}

/** Wrap a local ocproxy error body in the client protocol's shape. */
export function translateError(to: ClientProtocol, status: number, message: string): unknown {
  if (to === 'anthropic') return anthropicErrorBody(status, message);
  return { error: { message, type: 'invalid_request_error', code: 'invalid_request_error' } };
}
