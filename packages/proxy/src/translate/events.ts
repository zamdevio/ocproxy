/**
 * Neutral stream events shared by every wire decoder and encoder. Two protocols
 * today (OpenAI Chat Completions, Anthropic Messages), more later (Gemini,
 * Responses API) without rewriting the converters.
 */
export type FinishReason = 'stop' | 'length' | 'tool_use' | 'refusal' | 'error';

export type ErrorKind =
  | 'invalid_request_error'
  | 'authentication_error'
  | 'permission_error'
  | 'not_found_error'
  | 'request_too_large'
  | 'rate_limit_error'
  | 'overloaded_error'
  | 'api_error';

export type StreamEvent =
  | { type: 'start'; id: string; model: string; inputTokens?: number }
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string; signature?: string }
  | { type: 'tool_start'; index: number; id: string; name: string }
  | { type: 'tool_args'; index: number; delta: string }
  | { type: 'usage'; input?: number; output?: number; cacheRead?: number; cacheWrite?: number }
  | { type: 'finish'; reason: FinishReason; stopSequence?: string }
  | { type: 'error'; status: number; kind: ErrorKind; message: string };

export interface EncodeOptions {
  stream: boolean;
  inputTokens?: number;
  includeUsage?: boolean;
}

/** Split an SSE byte/text payload into data lines, ignoring pings and comments. */
export function sseDataLines(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data && data !== '[DONE]') out.push(data);
  }
  return out;
}

/** Placeholder signatures are stripped on Anthropic pass-through (see phase risks). */
export const PLACEHOLDER_SIGNATURE_PREFIX = 'ocproxy:';
