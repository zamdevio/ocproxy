import type { FormatType } from '@ocproxy/core';
import { errorKindForStatus } from './errors';
import type { EncodeOptions, FinishReason, StreamEvent } from './events';
import { sseDataLines } from './events';

function finishOf(value: unknown): FinishReason {
  const name = String(value ?? '').toUpperCase();
  if (name === 'MAX_TOKENS' || name === 'LENGTH') return 'length';
  if (name === 'SAFETY' || name === 'RECITATION' || name === 'BLOCKLIST' || name === 'PROHIBITED_CONTENT') {
    return 'refusal';
  }
  return 'stop';
}

function textOfParts(parts: unknown): string {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) => {
      if (part && typeof part === 'object') {
        const p = part as Record<string, unknown>;
        if (typeof p.text === 'string') return p.text;
        if (p.text !== undefined) return String(p.text);
      }
      return '';
    })
    .join('');
}

function candidateOf(raw: Record<string, unknown>): Record<string, unknown> | null {
  const candidates = raw.candidates;
  if (!Array.isArray(candidates)) return null;
  const first = candidates[0];
  return first && typeof first === 'object' ? (first as Record<string, unknown>) : null;
}

function usageEvent(raw: Record<string, unknown>): StreamEvent | null {
  const meta = raw.usageMetadata;
  if (!meta || typeof meta !== 'object') return null;
  const u = meta as Record<string, unknown>;
  const input = typeof u.promptTokenCount === 'number' ? u.promptTokenCount : undefined;
  const output = typeof u.candidatesTokenCount === 'number' ? u.candidatesTokenCount : undefined;
  const cacheRead = typeof u.cachedContentTokenCount === 'number' ? u.cachedContentTokenCount : undefined;
  if (input === undefined && output === undefined && cacheRead === undefined) return null;
  return { type: 'usage', input, output, cacheRead };
}

function errorEvent(raw: Record<string, unknown>, status: number): StreamEvent[] {
  const err = (raw.error ?? raw) as Record<string, unknown>;
  const code = typeof err.code === 'number' ? err.code : status;
  return [
    {
      type: 'error',
      status: code,
      kind: errorKindForStatus(code),
      message: String(err.message ?? 'upstream error'),
    },
  ];
}

/** Decode a Gemini generateContent JSON body or streamGenerateContent SSE stream. */
export function decodeGemini(body: string, contentType: string): StreamEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return decodeGeminiObject(parsed as Record<string, unknown>);
  }
  const events: StreamEvent[] = [];
  let startEmitted = false;
  for (const line of sseDataLines(body)) {
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (obj.error) return errorEvent(obj, 400);
    const chunkEvents = decodeGeminiObject(obj, startEmitted);
    if (chunkEvents.some((e) => e.type === 'start')) startEmitted = true;
    events.push(...chunkEvents);
  }
  if (events.length === 0 || !events.some((e) => e.type === 'finish' || e.type === 'error')) {
    events.push({ type: 'finish', reason: 'stop' });
  }
  return events;
}

/** Decode a Gemini response object into neutral events (text, reasoning, tool calls, usage). */
export function decodeGeminiObject(raw: Record<string, unknown>, startEmitted = false): StreamEvent[] {
  if (raw.error) return errorEvent(raw, 400);
  const out: StreamEvent[] = [];
  if (!startEmitted) {
    out.push({ type: 'start', id: String(raw.responseId ?? ''), model: String(raw.modelVersion ?? '') });
  }
  const content = candidateOf(raw);
  const parts = Array.isArray((content?.content as Record<string, unknown> | undefined)?.parts)
    ? ((content?.content as Record<string, unknown>).parts as unknown[])
    : [];
  let toolIndex = 0;
  const textParts: string[] = [];
  for (const rawPart of parts) {
    const part = asRecord(rawPart);
    if (typeof part.text === 'string') {
      textParts.push(part.text);
    } else if (part.functionCall !== undefined) {
      const call = asRecord(part.functionCall);
      const idx = toolIndex++;
      const id = typeof call.id === 'string' && call.id ? call.id : `call_${String(call.name ?? 'tool')}_${idx}`;
      out.push({ type: 'tool_start', index: idx, id, name: String(call.name ?? '') });
      out.push({ type: 'tool_args', index: idx, delta: JSON.stringify(call.args ?? {}) });
    } else if (part.thought === true || part.thoughtSignature !== undefined) {
      // Gemini thought parts carry the reasoning summary; expose them as reasoning events.
      if (typeof part.text === 'string' && part.text) out.push({ type: 'reasoning', delta: part.text });
      else out.push({ type: 'reasoning', delta: '' });
    } else if (part.executableCode !== undefined || part.codeExecutionResult !== undefined) {
      // No neutral event type for code execution; recorded via dropped accounting in higher layers.
    }
  }
  if (textParts.length) out.push({ type: 'text', delta: textParts.join('') });
  const usage = usageEvent(raw);
  if (usage) out.push(usage);
  if (content?.finishReason != null) {
    out.push({
      type: 'finish',
      reason: toolIndex > 0 ? 'tool_use' : finishOf(content.finishReason),
    });
  } else if (toolIndex > 0) {
    out.push({ type: 'finish', reason: 'tool_use' });
  }
  return out;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function geminiError(events: StreamEvent[], stream: boolean): string | null {
  const err = events.find((e): e is Extract<StreamEvent, { type: 'error' }> => e.type === 'error');
  if (!err) return null;
  const body = { error: { code: err.status, message: err.message, status: err.kind.toUpperCase() } };
  return stream ? `data: ${JSON.stringify(body)}\n\n` : JSON.stringify(body);
}

/** Encode neutral events into Gemini generateContent JSON or streamGenerateContent SSE. */
export function encodeGemini(events: StreamEvent[], opts: EncodeOptions): string {
  const err = geminiError(events, opts.stream);
  if (err !== null) return err;

  const start = events.find((e): e is Extract<StreamEvent, { type: 'start' }> => e.type === 'start');
  const finish = events.find((e): e is Extract<StreamEvent, { type: 'finish' }> => e.type === 'finish');
  const usage = events.find((e): e is Extract<StreamEvent, { type: 'usage' }> => e.type === 'usage');
  const parts: unknown[] = [];
  const tools = new Map<number, { id: string; name: string; args: string }>();
  for (const e of events) {
    switch (e.type) {
      case 'text':
        if (e.delta) parts.push({ text: e.delta });
        break;
      case 'reasoning':
        parts.push({ text: e.delta, thought: true });
        break;
      case 'tool_start':
        tools.set(e.index, { id: e.id, name: e.name, args: '' });
        break;
      case 'tool_args': {
        const t = tools.get(e.index);
        if (t) t.args += e.delta;
        break;
      }
      case 'start':
      case 'usage':
      case 'finish':
      case 'error':
        break;
      default: {
        const exhaustive: never = e;
        return exhaustive;
      }
    }
  }
  for (const t of tools.values()) {
    let args: unknown = {};
    try {
      args = t.args ? JSON.parse(t.args) : {};
    } catch {
      args = {};
    }
    parts.push({ functionCall: { name: t.name, args } });
  }
  const finishReason = finish?.reason === 'length' ? 'MAX_TOKENS' : finish?.reason === 'refusal' ? 'SAFETY' : 'STOP';
  const response: Record<string, unknown> = {
    ...(start?.model ? { modelVersion: start.model } : {}),
    ...(start?.id ? { responseId: start.id } : {}),
  };
  if (usage) {
    response.usageMetadata = {
      promptTokenCount: usage.input ?? 0,
      candidatesTokenCount: usage.output ?? 0,
      ...(usage.cacheRead !== undefined ? { cachedContentTokenCount: usage.cacheRead } : {}),
    };
  }
  if (!opts.stream) {
    response.candidates = [{ content: { role: 'model', parts }, finishReason, index: 0 }];
    return JSON.stringify(response);
  }
  // Always emit at least one chunk with content; one chunk per part for incremental deltas.
  const chunks = parts.length ? parts.map((part) => [part]) : [[]];
  let out = '';
  for (let i = 0; i < chunks.length; i++) {
    const final = i === chunks.length - 1;
    const chunk: Record<string, unknown> = {};
    if (i === 0) {
      if (start?.model) chunk.modelVersion = start.model;
      if (start?.id) chunk.responseId = start.id;
    }
    chunk.candidates = [
      {
        content: { role: 'model', parts: chunks[i] },
        ...(final ? { finishReason } : {}),
        index: 0,
      },
    ];
    if (final && response.usageMetadata) chunk.usageMetadata = response.usageMetadata;
    out += `data: ${JSON.stringify(chunk)}\n\n`;
  }
  return out;
}

/** Gemini provider codec entry for the provider-agnostic registry. */
export const geminiCodec = {
  decode: (_format: FormatType, raw: string, contentType?: string): StreamEvent[] =>
    decodeGemini(raw, contentType ?? ''),
  encode: (_format: FormatType, events: StreamEvent[], opts: EncodeOptions): string => encodeGemini(events, opts),
};
