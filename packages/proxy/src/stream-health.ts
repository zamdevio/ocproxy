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
          state.truncated = true;
          onTruncated?.();
          controller.enqueue(encoder.encode(syntheticFrame(protocol)));
        }
        controller.close();
        return;
      }
      const text = decoder.decode(value, { stream: true });
      buffer += text;
      if (hasTerminal(protocol, buffer)) terminal = true;
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
