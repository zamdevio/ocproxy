import type { FormatType } from '@ocproxy/core';

const ERROR_MESSAGE = 'upstream stream ended before a terminal event';

function syntheticFrame(protocol: FormatType): string {
  if (protocol === 'anthropic') {
    return `event: error\ndata: {"type":"error","error":{"type":"api_error","message":"${ERROR_MESSAGE}"}}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n`;
  }
  if (protocol === 'gemini') {
    return `data: {"error":{"code":500,"message":"${ERROR_MESSAGE}","status":"API_ERROR"}}\n\ndata: {"candidates":[{"content":{"role":"model","parts":[]},"finishReason":"STOP","index":0}]}\n\n`;
  }
  return `data: {"error":{"message":"${ERROR_MESSAGE}","type":"api_error","code":"api_error"}}\n\ndata: [DONE]\n\n`;
}

function hasTerminal(protocol: FormatType, buffer: string): boolean {
  if (protocol === 'anthropic') {
    return (
      buffer.includes('event: message_stop') ||
      buffer.includes('"type":"message_stop"') ||
      buffer.includes('"type": "message_stop"')
    );
  }
  if (protocol === 'gemini') {
    return /"finishReason"\s*:/i.test(buffer) || buffer.includes('"error"');
  }
  return (
    buffer.includes('data: [DONE]') || /"finish_reason"\s*:\s*"(?!null)/.test(buffer) || buffer.includes('"error"')
  );
}

/**
 * Hold an SSE response until its first chunk arrives (bounded timeout) so an
 * empty/early-dying 200 can fail over before bytes are committed.
 */
export async function peekFirstSseChunk(res: Response, timeoutMs: number): Promise<Response | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  let first: { done: boolean; value?: Uint8Array } | 'timeout';
  try {
    first = await Promise.race([reader.read(), timeout]);
  } catch {
    await reader.cancel().catch(() => {});
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (first === 'timeout') {
    await reader.cancel().catch(() => {});
    return null;
  }
  if (first.done || !first.value) {
    if (!first.done) await reader.cancel().catch(() => {});
    return null;
  }
  const firstChunk = first.value;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(firstChunk);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/**
 * Wrap an SSE body so a stream that closes without its terminal event gets a
 * protocol-appropriate synthetic terminal/error frame and an audit warning.
 */
export function wrapTruncatedSse(
  protocol: FormatType,
  body: ReadableStream<Uint8Array>,
  state: { truncated: boolean },
  onTruncated?: () => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  let terminal = false;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        if (!terminal) {
          const tail = decoder.decode();
          if (tail) buffer += tail;
          state.truncated = true;
          onTruncated?.();
          const prefix = buffer && !buffer.endsWith('\n\n') ? '\n\n' : '';
          controller.enqueue(encoder.encode(prefix + syntheticFrame(protocol)));
        }
        controller.close();
        return;
      }
      const text = decoder.decode(value, { stream: true });
      if (!terminal) {
        buffer += text;
        if (hasTerminal(protocol, buffer)) {
          terminal = true;
          buffer = '';
        } else if (buffer.length > 4096) {
          buffer = buffer.slice(-2048);
        }
      }
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
