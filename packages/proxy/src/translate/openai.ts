import type { FormatType } from '@ocproxy/core';
import { errorKindForStatus } from './errors';
import { type EncodeOptions, type FinishReason, type StreamEvent, sseDataLines } from './events';

const FINISH_REASONS: Record<string, FinishReason> = {
  stop: 'stop',
  length: 'length',
  tool_calls: 'tool_use',
  function_call: 'tool_use',
  content_filter: 'refusal',
};

function finishOf(value: unknown): FinishReason {
  return typeof value === 'string' ? (FINISH_REASONS[value] ?? 'stop') : 'stop';
}

function usageOf(raw: unknown): StreamEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as Record<string, unknown>;
  const input = typeof u.prompt_tokens === 'number' ? u.prompt_tokens : undefined;
  const output = typeof u.completion_tokens === 'number' ? u.completion_tokens : undefined;
  if (input === undefined && output === undefined) return null;
  return { type: 'usage', input, output };
}

interface ToolBuffer {
  id: string;
  name: string;
  args: string;
  started: boolean;
}

class OpenaiStreamDecoder {
  private events: StreamEvent[] = [];
  private tools = new Map<number, ToolBuffer>();
  private usage: StreamEvent | null = null;
  private finish: FinishReason = 'stop';
  private sawStart = false;
  private seq = 0;
  private nameOnlyPending = new Set<number>();

  private toolFor(index: number): ToolBuffer {
    let t = this.tools.get(index);
    if (!t) {
      t = { id: '', name: '', args: '', started: false };
      this.tools.set(index, t);
    }
    return t;
  }

  private publishTool(index: number, force = false): void {
    const t = this.toolFor(index);
    if (t.started) {
      if (t.args) {
        this.events.push({ type: 'tool_args', index, delta: t.args });
        t.args = '';
      }
      return;
    }
    // Buffer a name-only first chunk until arguments, an id, or stream finish.
    if (!force && !t.args && !t.id && t.name && this.nameOnlyPending.has(index)) return;
    this.nameOnlyPending.delete(index);
    if (!t.id) t.id = `toolu_${Date.now().toString(36)}_${++this.seq}`;
    this.events.push({ type: 'tool_start', index, id: t.id, name: t.name || 'unknown' });
    t.started = true;
    if (t.args) {
      this.events.push({ type: 'tool_args', index, delta: t.args });
      t.args = '';
    }
  }

  consumeChunk(raw: Record<string, unknown>): void {
    const chosen = Array.isArray(raw.choices) ? (raw.choices[0] as Record<string, unknown> | undefined) : undefined;
    const delta = (chosen?.delta ?? {}) as Record<string, unknown>;
    if (!this.sawStart) {
      this.sawStart = true;
      this.events.push({
        type: 'start',
        id: String(raw.id ?? ''),
        model: String(raw.model ?? ''),
      });
    }
    if (typeof delta.content === 'string' && delta.content) {
      this.events.push({ type: 'text', delta: delta.content });
    }
    const reasoning = delta.reasoning_content ?? delta.reasoning;
    if (typeof reasoning === 'string' && reasoning) {
      this.events.push({ type: 'reasoning', delta: reasoning });
    }
    const calls = Array.isArray(delta.tool_calls) ? delta.tool_calls : [];
    for (const c of calls) {
      if (!c || typeof c !== 'object') continue;
      const call = c as Record<string, unknown>;
      const index = typeof call.index === 'number' ? call.index : 0;
      const fn = (call.function ?? {}) as Record<string, unknown>;
      const t = this.toolFor(index);
      if (typeof call.id === 'string' && call.id) t.id = call.id;
      if (typeof fn.name === 'string' && fn.name) t.name = fn.name;
      if (typeof fn.arguments === 'string') t.args += fn.arguments;
      if (t.name && !t.args && !t.id && !this.nameOnlyPending.has(index)) {
        // Defer publishing until we see whether a later chunk carries args/id.
        this.nameOnlyPending.add(index);
      } else {
        this.publishTool(index);
      }
    }
    // A chunk that advances text or finishes the turn closes any buffered tool starts.
    if (this.nameOnlyPending.size > 0 && (delta.content || chosen?.finish_reason != null)) {
      for (const index of [...this.nameOnlyPending]) this.publishTool(index, true);
    }
    const u = usageOf(raw.usage);
    if (u) this.usage = u;
    if (chosen?.finish_reason != null) this.finish = finishOf(chosen.finish_reason);
  }

  drain(): StreamEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  finishStream(): StreamEvent[] {
    for (const index of [...this.tools.keys()]) this.publishTool(index, true);
    if (this.usage) this.events.push(this.usage);
    this.events.push({ type: 'finish', reason: this.finish });
    return this.drain();
  }
}

export function createOpenaiSseDecoder() {
  const decoder = new OpenaiStreamDecoder();
  return {
    push(raw: Record<string, unknown>): StreamEvent[] {
      if (raw.error && typeof raw.error === 'object') {
        const err = raw.error as Record<string, unknown>;
        const status = typeof err.status === 'number' ? err.status : 400;
        return [
          {
            type: 'error',
            status,
            kind: errorKindForStatus(status),
            message: String(err.message ?? err.code ?? 'upstream error'),
          },
        ];
      }
      decoder.consumeChunk(raw);
      return decoder.drain();
    },
    end(): StreamEvent[] {
      return decoder.finishStream();
    },
  };
}

export function createOpenaiStreamEncoder(includeUsage = true) {
  let id = '';
  let model = '';
  let started = false;
  let usage: Extract<StreamEvent, { type: 'usage' }> | undefined;
  let finish: Extract<StreamEvent, { type: 'finish' }> | undefined;
  const begin = () => {
    if (started) return '';
    started = true;
    return openaiChunk(id, model, { role: 'assistant' });
  };
  return {
    push(event: StreamEvent): string {
      if (event.type === 'error') {
        const body = { error: { message: event.message, type: event.kind, code: event.kind } };
        return `data: ${JSON.stringify(body)}\n\ndata: [DONE]\n\n`;
      }
      if (event.type === 'start') {
        id = event.id;
        model = event.model;
        return begin();
      }
      let out = begin();
      if (event.type === 'text') out += openaiChunk(id, model, { content: event.delta });
      else if (event.type === 'reasoning') out += openaiChunk(id, model, { reasoning_content: event.delta });
      else if (event.type === 'tool_start') {
        out += openaiChunk(id, model, {
          tool_calls: [
            { index: event.index, id: event.id, type: 'function', function: { name: event.name, arguments: '' } },
          ],
        });
      } else if (event.type === 'tool_args') {
        out += openaiChunk(id, model, { tool_calls: [{ index: event.index, function: { arguments: event.delta } }] });
      } else if (event.type === 'usage') usage = event;
      else if (event.type === 'finish') finish = event;
      return out;
    },
    end(): string {
      let out = begin();
      if (includeUsage && usage) {
        out += `data: ${JSON.stringify({
          id,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [],
          usage: {
            prompt_tokens: usage.input ?? 0,
            completion_tokens: usage.output ?? 0,
            total_tokens: (usage.input ?? 0) + (usage.output ?? 0),
          },
        })}\n\n`;
      }
      out += openaiChunk(
        id,
        model,
        {},
        finish?.reason === 'tool_use'
          ? 'tool_calls'
          : finish?.reason === 'refusal'
            ? 'content_filter'
            : (finish?.reason ?? 'stop'),
      );
      return `${out}data: [DONE]\n\n`;
    },
  };
}

function decodeJsonCompletion(raw: Record<string, unknown>): StreamEvent[] {
  const decoder = new OpenaiStreamDecoder();
  const chosen = Array.isArray(raw.choices) ? (raw.choices[0] as Record<string, unknown> | undefined) : undefined;
  const message = (chosen?.message ?? {}) as Record<string, unknown>;
  const delta: Record<string, unknown> = {
    content: message.content,
    reasoning_content: message.reasoning_content,
    reasoning: message.reasoning,
    tool_calls: message.tool_calls,
  };
  decoder.consumeChunk({ ...raw, choices: [{ ...chosen, delta, finish_reason: chosen?.finish_reason }] });
  return decoder.finishStream();
}

/** Decode OpenAI chat JSON or SSE into neutral stream events. */
export function decodeOpenai(body: string, contentType: string): StreamEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (obj.error && typeof obj.error === 'object') {
      const err = obj.error as Record<string, unknown>;
      const status = typeof err.status === 'number' ? err.status : 400;
      return [
        {
          type: 'error',
          status,
          kind: errorKindForStatus(status),
          message: String(err.message ?? err.code ?? 'upstream error'),
        },
      ];
    }
    return decodeJsonCompletion(obj);
  }
  const decoder = new OpenaiStreamDecoder();
  for (const line of sseDataLines(body)) {
    try {
      const obj = JSON.parse(line) as Record<string, unknown>;
      if (obj.error && typeof obj.error === 'object') {
        const err = obj.error as Record<string, unknown>;
        const status = typeof err.status === 'number' ? err.status : 400;
        return [
          {
            type: 'error',
            status,
            kind: errorKindForStatus(status),
            message: String(err.message ?? err.code ?? 'upstream error'),
          },
        ];
      }
      decoder.consumeChunk(obj);
    } catch {
      /* ignore malformed SSE data line */
    }
  }
  return decoder.finishStream();
}

function openaiChunk(id: string, model: string, delta: Record<string, unknown>, finishReason: unknown = null): string {
  return `data: ${JSON.stringify({
    id,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  })}\n\n`;
}

/** Encode neutral events into OpenAI chat SSE (or JSON when stream is false). */
export function encodeOpenai(events: StreamEvent[], opts: { stream: boolean; includeUsage?: boolean }): string {
  const err = events.find((e): e is Extract<StreamEvent, { type: 'error' }> => e.type === 'error');
  if (err) {
    const body = { error: { message: err.message, type: err.kind, code: err.kind } };
    return opts.stream ? `data: ${JSON.stringify(body)}\n\ndata: [DONE]\n\n` : JSON.stringify(body);
  }

  const start = events.find((e): e is Extract<StreamEvent, { type: 'start' }> => e.type === 'start');
  const id = start?.id ?? '';
  const model = start?.model ?? '';
  const usage = events.find((e): e is Extract<StreamEvent, { type: 'usage' }> => e.type === 'usage');
  const finish = events.find((e): e is Extract<StreamEvent, { type: 'finish' }> => e.type === 'finish');

  if (!opts.stream) {
    let content: string | null = null;
    const toolCalls = new Map<number, Record<string, unknown>>();
    let reasoning: string | null = null;
    for (const e of events) {
      switch (e.type) {
        case 'text':
          content = (content ?? '') + e.delta;
          break;
        case 'reasoning':
          reasoning = (reasoning ?? '') + e.delta;
          break;
        case 'tool_start':
          toolCalls.set(e.index, {
            index: e.index,
            id: e.id,
            type: 'function',
            function: { name: e.name, arguments: '' },
          });
          break;
        case 'tool_args': {
          const call = toolCalls.get(e.index) as { function: { arguments: string } } | undefined;
          if (call) call.function.arguments += e.delta;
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
    const message: Record<string, unknown> = { role: 'assistant', content };
    if (reasoning !== null) message.reasoning_content = reasoning;
    if (toolCalls.size) message.tool_calls = [...toolCalls.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    return JSON.stringify({
      id,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [
        { index: 0, message, finish_reason: finish?.reason === 'tool_use' ? 'tool_calls' : (finish?.reason ?? 'stop') },
      ],
      ...(usage
        ? {
            usage: {
              prompt_tokens: usage.input ?? 0,
              completion_tokens: usage.output ?? 0,
              total_tokens: (usage.input ?? 0) + (usage.output ?? 0),
            },
          }
        : {}),
    });
  }

  let out = openaiChunk(id, model, { role: 'assistant' });
  const byIndex = new Map<number, string>();
  for (const e of events) {
    switch (e.type) {
      case 'text':
        out += openaiChunk(id, model, { content: e.delta });
        break;
      case 'reasoning':
        out += openaiChunk(id, model, { reasoning_content: e.delta });
        break;
      case 'tool_start': {
        byIndex.set(e.index, e.id);
        out += openaiChunk(id, model, {
          tool_calls: [{ index: e.index, id: e.id, type: 'function', function: { name: e.name, arguments: '' } }],
        });
        break;
      }
      case 'tool_args':
        out += openaiChunk(id, model, {
          tool_calls: [{ index: e.index, function: { arguments: e.delta } }],
        });
        break;
      case 'usage':
        if (opts.includeUsage) {
          out += `data: ${JSON.stringify({
            id,
            object: 'chat.completion.chunk',
            created: Math.floor(Date.now() / 1000),
            model,
            choices: [],
            usage: {
              prompt_tokens: e.input ?? 0,
              completion_tokens: e.output ?? 0,
              total_tokens: (e.input ?? 0) + (e.output ?? 0),
            },
          })}\n\n`;
        }
        break;
      case 'finish':
        out += openaiChunk(
          id,
          model,
          {},
          e.reason === 'tool_use' ? 'tool_calls' : e.reason === 'refusal' ? 'content_filter' : e.reason,
        );
        break;
      case 'start':
      case 'error':
        break;
      default: {
        const exhaustive: never = e;
        return exhaustive;
      }
    }
  }
  return `${out}data: [DONE]\n\n`;
}

/** OpenAI Chat Completions provider codec entry for the provider-agnostic registry. */
export const openaiCodec = {
  decode: (_format: FormatType, raw: string, contentType?: string): StreamEvent[] =>
    decodeOpenai(raw, contentType ?? ''),
  encode: (_format: FormatType, events: StreamEvent[], opts: EncodeOptions): string =>
    encodeOpenai(events, { stream: opts.stream, includeUsage: opts.includeUsage }),
};
