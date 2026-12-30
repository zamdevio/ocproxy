import type { FormatType, UpstreamConfig } from '@ocproxy/core';
import { estimateTokens } from '../context';
import { anthropicErrorBody } from './errors';
import type { StreamEvent } from './events';
import { type RequestTranslation, decodeRequest, encodeRequest } from './ir';
import { decode, encode } from './registry';

export type ClientProtocol = FormatType;
export type Wire = FormatType;

export type TranslationPlan =
  | { kind: 'native'; format: FormatType }
  | { kind: 'translate'; from: FormatType; to: FormatType }
  | { kind: 'mismatch'; client: FormatType; upstream: FormatType | null };

export type TranslationResult = {
  body: string;
  contentType: string;
  dropped: string[];
};

export type FormatSelection =
  | { kind: 'native'; format: FormatType }
  | { kind: 'convert'; from: FormatType; to: FormatType }
  | { kind: 'none'; reason: string };

/** Native wire for a provider type when no formats are declared. */
export function nativeFormatForType(type: string): FormatType {
  if (type === 'anthropic') return 'anthropic';
  if (type === 'google') return 'gemini';
  return 'openai';
}

/** Passed formats on an upstream, in declared order. */
export function passedFormats(cfg: UpstreamConfig): FormatType[] {
  if (!cfg.formats || cfg.formats.length === 0) return [nativeFormatForType(cfg.type)];
  return cfg.formats.filter((f) => f.probe === 'passed').map((f) => f.type);
}

const CONVERT_ORDER: FormatType[] = ['openai', 'anthropic', 'gemini'];

/**
 * Two-mode format selection. A client format that the upstream proved natively
 * routes untouched (Mode 1). Otherwise convert to the adapter's native wire when
 * that format passed, else the first passed format in openai → anthropic → gemini
 * order. Never configured per client-upstream pair.
 */
export function selectFormat(clientFormat: FormatType, cfg: UpstreamConfig): FormatSelection {
  const passed = passedFormats(cfg);
  if (passed.includes(clientFormat)) return { kind: 'native', format: clientFormat };
  const alternatives = passed.filter((f) => f !== clientFormat);
  if (alternatives.length === 0) {
    return { kind: 'none', reason: 'this provider has no passed format probes' };
  }
  const native = nativeFormatForType(cfg.type ?? 'openai-compatible');
  const target = alternatives.includes(native)
    ? native
    : (CONVERT_ORDER.find((format) => alternatives.includes(format)) as FormatType);
  return { kind: 'convert', from: clientFormat, to: target };
}

/** Kept for callers that only know the two format names. */
export function planTranslation(client: ClientProtocol, wire: Wire): TranslationPlan {
  if (client === wire) return { kind: 'native', format: client };
  return { kind: 'translate', from: client, to: wire };
}

/** Convert a client request body to the chosen upstream format through the request IR. */
export function translateRequest(
  client: ClientProtocol,
  wire: Wire,
  body: Record<string, unknown>,
  opts?: { stream?: boolean },
): RequestTranslation {
  if (client === wire) return { body, dropped: [] };
  const ir = decodeRequest(client, body, opts);
  return encodeRequest(wire, ir);
}

/** Estimate input tokens for the Anthropic `message_start` event. */
export function estimateRequestTokens(body: Record<string, unknown>, dropped: string[]): number {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const system = body.system;
  const rows = [...messages, ...tools, ...(system ? [system] : [])];
  return estimateTokens(rows) + dropped.length;
}

/** Decode an upstream body to events, then encode for the client format. */
export function translateResponse(
  from: Wire,
  to: ClientProtocol,
  body: string,
  contentType: string,
  opts: { stream: boolean; inputTokens: number; includeUsage?: boolean },
): TranslationResult {
  const events: StreamEvent[] = decode(from, body, contentType);
  return {
    body: encode(to, events, {
      stream: opts.stream,
      inputTokens: opts.inputTokens,
      includeUsage: opts.includeUsage,
    }),
    contentType: opts.stream ? 'text/event-stream' : 'application/json',
    dropped: [],
  };
}

/** Wrap a local ocproxy error body in the client protocol's shape. */
export function translateError(to: ClientProtocol, status: number, message: string): unknown {
  if (to === 'anthropic') return anthropicErrorBody(status, message);
  if (to === 'gemini') {
    return { error: { code: status, message, status: 'ERROR' } };
  }
  return { error: { message, type: 'invalid_request_error', code: 'invalid_request_error' } };
}

export { decode, encode } from './registry';
export { decodeRequest, encodeRequest, type RequestTranslation } from './ir';
