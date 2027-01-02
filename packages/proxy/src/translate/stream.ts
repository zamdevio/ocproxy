import type { FormatType } from '@ocproxy/core';
import { createAnthropicSseDecoder, createAnthropicStreamEncoder } from './anthropic';
import type { StreamEvent } from './events';
import { createGeminiSseDecoder, createGeminiStreamEncoder } from './gemini';
import { createOpenaiSseDecoder, createOpenaiStreamEncoder } from './openai';

function decoderFor(format: FormatType) {
  switch (format) {
    case 'anthropic':
      return createAnthropicSseDecoder();
    case 'gemini':
      return createGeminiSseDecoder();
    case 'openai':
      return createOpenaiSseDecoder();
    default: {
      const exhaustive: never = format;
      throw new Error(`unsupported format ${String(exhaustive)}`);
    }
  }
}

function encoderFor(format: FormatType, inputTokens: number) {
  switch (format) {
    case 'anthropic':
      return createAnthropicStreamEncoder(inputTokens);
    case 'gemini':
      return createGeminiStreamEncoder();
    case 'openai':
      return createOpenaiStreamEncoder(true);
    default: {
      const exhaustive: never = format;
      throw new Error(`unsupported format ${String(exhaustive)}`);
    }
  }
}

function feedLines(buffer: string, chunk: string, onLine: (line: string) => void): string {
  const text = buffer + chunk;
  const lines = text.split(/\r?\n/);
  const rest = lines.pop() ?? '';
  for (const line of lines) onLine(line);
  return rest;
}

/** Translate an upstream SSE body into the client format as chunks arrive. */
export function translateSseStream(
  from: FormatType,
  to: FormatType,
  body: ReadableStream<Uint8Array>,
  opts: { inputTokens: number; onTruncated?: () => void },
): ReadableStream<Uint8Array> {
  const decoder = decoderFor(from);
  const encoder = encoderFor(to, opts.inputTokens);
  const reader = body.getReader();
  const text = new TextDecoder();
  const out = new TextEncoder();
  let buffer = '';
  let ended = false;
  let upstreamTerminal = false;
  let errorEmitted = false;

  return new ReadableStream({
    async pull(controller) {
      if (ended) return;
      let emitted = false;
      const emit = (events: StreamEvent[]) => {
        for (const event of events) {
          if (event.type === 'finish' || event.type === 'error') upstreamTerminal = true;
          if (event.type === 'error') errorEmitted = true;
          const piece = encoder.push(event);
          if (!piece) continue;
          controller.enqueue(out.encode(piece));
          emitted = true;
        }
      };
      const consumeLine = (line: string) => {
        if (!line.startsWith('data:')) return;
        const data = line.slice(5).trim();
        if (!data) return;
        if (data === '[DONE]') {
          upstreamTerminal = true;
          return;
        }
        try {
          const parsed = JSON.parse(data) as Record<string, unknown>;
          const finishReason = (parsed.choices as Array<Record<string, unknown>> | undefined)?.[0]?.finish_reason;
          if (finishReason !== undefined && finishReason !== null) upstreamTerminal = true;
          const candidate = (parsed.candidates as Array<Record<string, unknown>> | undefined)?.[0];
          if (candidate && 'finishReason' in candidate) upstreamTerminal = true;
          if (parsed.type === 'message_stop') upstreamTerminal = true;
          if (parsed.error) upstreamTerminal = true;
          emit(decoder.push(parsed));
        } catch {
          /* ignore malformed SSE data */
        }
      };

      while (!ended && !emitted) {
        const { done, value } = await reader.read();
        if (done) {
          if (buffer.trim()) consumeLine(buffer);
          buffer = '';
          if (!upstreamTerminal) {
            opts.onTruncated?.();
            const piece = encoder.push({
              type: 'error',
              status: 500,
              kind: 'api_error',
              message: 'upstream stream ended before a terminal event',
            });
            if (piece) {
              controller.enqueue(out.encode(piece));
              emitted = true;
            }
            ended = true;
            controller.close();
            return;
          }
          if (errorEmitted) {
            ended = true;
            controller.close();
            return;
          }
          emit(decoder.end());
          if (errorEmitted) {
            ended = true;
            controller.close();
            return;
          }
          const tail = encoder.end();
          if (tail) {
            controller.enqueue(out.encode(tail));
            emitted = true;
          }
          ended = true;
          controller.close();
          return;
        }
        buffer = feedLines(buffer, text.decode(value, { stream: true }), consumeLine);
      }
    },
    cancel() {
      ended = true;
      return reader.cancel();
    },
  });
}
