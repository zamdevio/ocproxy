import type { FormatType } from '@ocproxy/core';
import { errorKindForStatus } from './errors';
import {
  type EncodeOptions,
  type FinishReason,
  PLACEHOLDER_SIGNATURE_PREFIX,
  type StreamEvent,
  sseDataLines,
} from './events';

const STOP_REASONS: Record<FinishReason, string> = {
  stop: 'end_turn',
  length: 'max_tokens',
  tool_use: 'tool_use',
  refusal: 'refusal',
  error: 'error',
};

function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** Encode neutral events into strict Anthropic SSE message stream order. */
export function encodeAnthropicSse(events: StreamEvent[], inputTokens: number): string {
  const err = events.find((e): e is Extract<StreamEvent, { type: 'error' }> => e.type === 'error');
  if (err) return sseEvent('error', { type: 'error', error: { type: err.kind, message: err.message } });

  const start = events.find((e): e is Extract<StreamEvent, { type: 'start' }> => e.type === 'start');
  const finish = events.find((e): e is Extract<StreamEvent, { type: 'finish' }> => e.type === 'finish');
  const model = start?.model ?? '';
  const id = start?.id || `msg_${Date.now().toString(36)}`;

  let out = sseEvent('message_start', {
    type: 'message_start',
    message: {
      id,
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: inputTokens, output_tokens: 0 },
    },
  });

  let openBlock: 'text' | 'thinking' | 'tool_use' | null = null;
  let blockIndex = -1;
  const toolIds = new Map<number, { id: string; name: string; blockIndex: number }>();
  const toolOrder: number[] = [];
  let lastUsage: Extract<StreamEvent, { type: 'usage' }> | undefined;

  const closeBlock = () => {
    if (openBlock) {
      out += sseEvent('content_block_stop', { type: 'content_block_stop', index: blockIndex });
      openBlock = null;
    }
  };
  const startBlock = (type: 'text' | 'thinking' | 'tool_use', init: Record<string, unknown>) => {
    if (openBlock === type) return;
    closeBlock();
    blockIndex++;
    openBlock = type;
    out += sseEvent('content_block_start', {
      type: 'content_block_start',
      index: blockIndex,
      content_block: { type, ...init },
    });
  };

  for (const e of events) {
    switch (e.type) {
      case 'reasoning':
        startBlock('thinking', { thinking: '', signature: '' });
        out += sseEvent('content_block_delta', {
          type: 'content_block_delta',
          index: blockIndex,
          delta: { type: 'thinking_delta', thinking: e.delta },
        });
        if (e.signature) {
          out += sseEvent('content_block_delta', {
            type: 'content_block_delta',
            index: blockIndex,
            delta: { type: 'signature_delta', signature: e.signature },
          });
        }
        break;
      case 'text':
        startBlock('text', { text: '' });
        out += sseEvent('content_block_delta', {
          type: 'content_block_delta',
          index: blockIndex,
          delta: { type: 'text_delta', text: e.delta },
        });
        break;
      case 'tool_start':
        closeBlock();
        blockIndex++;
        openBlock = 'tool_use';
        toolIds.set(e.index, { id: e.id, name: e.name, blockIndex });
        toolOrder.push(e.index);
        out += sseEvent('content_block_start', {
          type: 'content_block_start',
          index: blockIndex,
          content_block: { type: 'tool_use', id: e.id, name: e.name, input: {} },
        });
        break;
      case 'tool_args': {
        const tool = toolIds.get(e.index);
        if (!tool) break;
        if (openBlock !== 'tool_use' || blockIndex !== tool.blockIndex) {
          closeBlock();
          blockIndex = tool.blockIndex;
          openBlock = 'tool_use';
          out += sseEvent('content_block_start', {
            type: 'content_block_start',
            index: blockIndex,
            content_block: { type: 'tool_use', id: tool.id, name: tool.name, input: {} },
          });
        }
        out += sseEvent('content_block_delta', {
          type: 'content_block_delta',
          index: blockIndex,
          delta: { type: 'input_json_delta', partial_json: e.delta },
        });
        break;
      }
      case 'usage':
        lastUsage = e;
        break;
      case 'start':
      case 'finish':
      case 'error':
        break;
      default: {
        const exhaustive: never = e;
        return exhaustive;
      }
    }
  }
  closeBlock();

  const outputTokens = lastUsage?.output ?? 0;
  out += sseEvent('message_delta', {
    type: 'message_delta',
    delta: {
      stop_reason: finish ? STOP_REASONS[finish.reason] : 'end_turn',
      stop_sequence: finish?.stopSequence ?? null,
    },
    usage: {
      input_tokens: lastUsage?.input ?? inputTokens,
      output_tokens: outputTokens,
      ...(lastUsage?.cacheRead ? { cache_read_input_tokens: lastUsage.cacheRead } : {}),
      ...(lastUsage?.cacheWrite ? { cache_creation_input_tokens: lastUsage.cacheWrite } : {}),
    },
  });
  out += sseEvent('message_stop', { type: 'message_stop' });
  return out;
}

/** Encode neutral events into a single Anthropic `message` JSON object. */
export function encodeAnthropicJson(events: StreamEvent[], inputTokens: number): string {
  const err = events.find((e): e is Extract<StreamEvent, { type: 'error' }> => e.type === 'error');
  if (err) return JSON.stringify({ type: 'error', error: { type: err.kind, message: err.message } });

  const start = events.find((e): e is Extract<StreamEvent, { type: 'start' }> => e.type === 'start');
  const usage = events.find((e): e is Extract<StreamEvent, { type: 'usage' }> => e.type === 'usage');
  const finish = events.find((e): e is Extract<StreamEvent, { type: 'finish' }> => e.type === 'finish');
  const content: Array<Record<string, unknown>> = [];
  const tools = new Map<number, { id: string; name: string; args: string }>();

  for (const e of events) {
    switch (e.type) {
      case 'text': {
        const last = content[content.length - 1];
        if (last?.type === 'text') last.text = String(last.text ?? '') + e.delta;
        else content.push({ type: 'text', text: e.delta });
        break;
      }
      case 'reasoning': {
        const last = content[content.length - 1];
        if (last?.type === 'thinking') last.thinking = String(last.thinking ?? '') + e.delta;
        else content.push({ type: 'thinking', thinking: e.delta, signature: `${PLACEHOLDER_SIGNATURE_PREFIX}openai` });
        if (e.signature) (content[content.length - 1] as Record<string, unknown>).signature = e.signature;
        break;
      }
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
    let input: unknown = {};
    try {
      input = t.args ? JSON.parse(t.args) : {};
    } catch {
      input = {};
    }
    content.push({ type: 'tool_use', id: t.id, name: t.name, input });
  }
  return JSON.stringify({
    id: start?.id || `msg_${Date.now().toString(36)}`,
    type: 'message',
    role: 'assistant',
    model: start?.model ?? '',
    content,
    stop_reason: finish ? STOP_REASONS[finish.reason] : 'end_turn',
    stop_sequence: finish?.stopSequence ?? null,
    usage: {
      input_tokens: usage?.input ?? inputTokens,
      output_tokens: usage?.output ?? 0,
      ...(usage?.cacheRead ? { cache_read_input_tokens: usage.cacheRead } : {}),
      ...(usage?.cacheWrite ? { cache_creation_input_tokens: usage.cacheWrite } : {}),
    },
  });
}

function toolInputOf(block: Record<string, unknown>): string {
  const input = block.input;
  return input === undefined || input === null ? '{}' : typeof input === 'string' ? input : JSON.stringify(input);
}

/** Decode Anthropic Messages SSE or JSON into neutral stream events. */
export function decodeAnthropic(body: string): StreamEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (obj.type === 'error') {
      const err = (obj.error ?? {}) as Record<string, unknown>;
      const status = typeof err.status === 'number' ? err.status : 400;
      return [
        { type: 'error', status, kind: errorKindForStatus(status), message: String(err.message ?? 'upstream error') },
      ];
    }
    const events: StreamEvent[] = [{ type: 'start', id: String(obj.id ?? ''), model: String(obj.model ?? '') }];
    const content = Array.isArray(obj.content) ? obj.content : [];
    let toolIndex = 0;
    for (const raw of content) {
      if (!raw || typeof raw !== 'object') continue;
      const block = raw as Record<string, unknown>;
      if (block.type === 'text') events.push({ type: 'text', delta: String(block.text ?? '') });
      else if (block.type === 'thinking') {
        events.push({
          type: 'reasoning',
          delta: String(block.thinking ?? ''),
          signature: typeof block.signature === 'string' ? block.signature : undefined,
        });
      } else if (block.type === 'tool_use') {
        const index = toolIndex++;
        events.push({ type: 'tool_start', index, id: String(block.id ?? ''), name: String(block.name ?? '') });
        events.push({ type: 'tool_args', index, delta: toolInputOf(block) });
      }
    }
    // Preserve semantic event order: text/reasoning first, then tool calls.
    const heads = events.filter((e) => e.type === 'start');
    const tools = events.filter((e) => e.type === 'tool_start' || e.type === 'tool_args');
    const text = events.filter((e) => e.type !== 'start' && e.type !== 'tool_start' && e.type !== 'tool_args');
    const ordered = [...heads, ...text, ...tools];
    const usage = (obj.usage ?? {}) as Record<string, unknown>;
    ordered.push({
      type: 'usage',
      input: typeof usage.input_tokens === 'number' ? usage.input_tokens : undefined,
      output: typeof usage.output_tokens === 'number' ? usage.output_tokens : undefined,
    });
    const stopReason =
      obj.stop_reason === 'max_tokens'
        ? 'length'
        : obj.stop_reason === 'tool_use'
          ? 'tool_use'
          : obj.stop_reason === 'refusal'
            ? 'refusal'
            : 'stop';
    ordered.push({
      type: 'finish',
      reason: tools.length > 0 ? 'tool_use' : stopReason,
      stopSequence: typeof obj.stop_sequence === 'string' ? obj.stop_sequence : undefined,
    });
    return ordered;
  }

  const events: StreamEvent[] = [];
  const inputs = new Map<number, string>();
  const names = new Map<number, { id: string; name: string }>();
  let blockIndex = -1;
  let blockType: string | null = null;
  let started = false;
  let inputTokens = 0;
  let outputTokens = 0;
  let stopReason: FinishReason = 'stop';
  let stopSequence: string | undefined;

  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      const ev = line.slice(6).trim();
      if (ev === 'error') {
        // The following data line carries the error payload.
        continue;
      }
      continue;
    }
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(data) as Record<string, unknown>;
    } catch {
      continue;
    }
    const type = String(obj.type ?? '');
    if (type === 'error' || String((obj.error as Record<string, unknown> | undefined)?.type ?? '') !== '') {
      const err = (obj.error ?? obj) as Record<string, unknown>;
      const status = typeof err.status === 'number' ? err.status : 400;
      return [
        { type: 'error', status, kind: errorKindForStatus(status), message: String(err.message ?? 'upstream error') },
      ];
    }
    if (type === 'message_start') {
      const msg = (obj.message ?? {}) as Record<string, unknown>;
      const usage = (msg.usage ?? {}) as Record<string, unknown>;
      if (!started) {
        started = true;
        events.push({ type: 'start', id: String(msg.id ?? ''), model: String(msg.model ?? '') });
      }
      if (typeof usage.input_tokens === 'number') inputTokens = usage.input_tokens;
      continue;
    }
    if (type === 'content_block_start') {
      blockIndex = typeof obj.index === 'number' ? obj.index : events.length;
      const cb = (obj.content_block ?? {}) as Record<string, unknown>;
      blockType = String(cb.type ?? '');
      if (blockType === 'tool_use') {
        const id = String(cb.id ?? '');
        const name = String(cb.name ?? '');
        names.set(blockIndex, { id, name });
        inputs.set(blockIndex, '');
        events.push({ type: 'tool_start', index: blockIndex, id, name });
      }
      continue;
    }
    if (type === 'content_block_delta') {
      const idx = typeof obj.index === 'number' ? obj.index : blockIndex;
      const delta = (obj.delta ?? {}) as Record<string, unknown>;
      const dt = String(delta.type ?? '');
      if (dt === 'text_delta') events.push({ type: 'text', delta: String(delta.text ?? '') });
      else if (dt === 'thinking_delta') {
        events.push({ type: 'reasoning', delta: String(delta.thinking ?? '') });
      } else if (dt === 'signature_delta') {
        const sig = String(delta.signature ?? '');
        if (sig) {
          const last = [...events].reverse().find((e) => e.type === 'reasoning');
          if (last && last.type === 'reasoning') last.signature = sig;
        }
      } else if (dt === 'input_json_delta') {
        inputs.set(idx, (inputs.get(idx) ?? '') + String(delta.partial_json ?? ''));
      }
      continue;
    }
    if (type === 'content_block_stop') {
      const idx = typeof obj.index === 'number' ? obj.index : blockIndex;
      if (blockType === 'tool_use') {
        const json = inputs.get(idx) ?? '{}';
        events.push({ type: 'tool_args', index: idx, delta: json });
        inputs.delete(idx);
        names.delete(idx);
      }
      blockType = null;
      continue;
    }
    if (type === 'message_stop') {
      // Flush any unclosed tool_use block (encoders may omit content_block_stop).
      for (const [idx, json] of inputs.entries()) {
        if (names.has(idx)) events.push({ type: 'tool_args', index: idx, delta: json || '{}' });
      }
      inputs.clear();
      names.clear();
      events.push({ type: 'usage', input: inputTokens, output: outputTokens });
      events.push({ type: 'finish', reason: stopReason, stopSequence });
      break;
    }
    if (type === 'message_delta') {
      const delta = (obj.delta ?? {}) as Record<string, unknown>;
      const usage = (obj.usage ?? {}) as Record<string, unknown>;
      if (typeof delta.stop_reason === 'string') {
        stopReason =
          delta.stop_reason === 'max_tokens' ? 'length' : delta.stop_reason === 'tool_use' ? 'tool_use' : 'stop';
      }
      if (typeof delta.stop_sequence === 'string') stopSequence = delta.stop_sequence;
      if (typeof usage.output_tokens === 'number') outputTokens = usage.output_tokens;
    }
  }
  if (!started) events.unshift({ type: 'start', id: '', model: '' });
  return events;
}

/** Encode neutral events into Anthropic SSE or JSON per the client's stream flag. */
export function encodeAnthropic(events: StreamEvent[], opts: { stream: boolean; inputTokens: number }): string {
  return opts.stream ? encodeAnthropicSse(events, opts.inputTokens) : encodeAnthropicJson(events, opts.inputTokens);
}

/** Anthropic Messages provider codec entry for the provider-agnostic registry. */
export const anthropicCodec = {
  decode: (_format: FormatType, raw: string, _contentType?: string): StreamEvent[] => decodeAnthropic(raw),
  encode: (_format: FormatType, events: StreamEvent[], opts: EncodeOptions): string =>
    encodeAnthropic(events, { stream: opts.stream, inputTokens: opts.inputTokens ?? 0 }),
};

export function createAnthropicSseDecoder() {
  const inputs = new Map<number, string>();
  const names = new Map<number, { id: string; name: string }>();
  let blockIndex = -1;
  let blockType: string | null = null;
  let started = false;
  let inputTokens = 0;
  let outputTokens = 0;
  let stopReason: FinishReason = 'stop';
  let stopSequence: string | undefined;
  let finished = false;
  return {
    push(obj: Record<string, unknown>): StreamEvent[] {
      const events: StreamEvent[] = [];
      const type = String(obj.type ?? '');
      if (type === 'error' || String((obj.error as Record<string, unknown> | undefined)?.type ?? '') !== '') {
        const err = (obj.error ?? obj) as Record<string, unknown>;
        const status = typeof err.status === 'number' ? err.status : 400;
        return [
          { type: 'error', status, kind: errorKindForStatus(status), message: String(err.message ?? 'upstream error') },
        ];
      }
      if (type === 'message_start') {
        const msg = (obj.message ?? {}) as Record<string, unknown>;
        const usage = (msg.usage ?? {}) as Record<string, unknown>;
        if (!started) {
          started = true;
          events.push({ type: 'start', id: String(msg.id ?? ''), model: String(msg.model ?? '') });
        }
        if (typeof usage.input_tokens === 'number') inputTokens = usage.input_tokens;
        return events;
      }
      if (type === 'content_block_start') {
        blockIndex = typeof obj.index === 'number' ? obj.index : blockIndex + 1;
        const cb = (obj.content_block ?? {}) as Record<string, unknown>;
        blockType = String(cb.type ?? '');
        if (blockType === 'tool_use') {
          const id = String(cb.id ?? '');
          const name = String(cb.name ?? '');
          names.set(blockIndex, { id, name });
          inputs.set(blockIndex, '');
          events.push({ type: 'tool_start', index: blockIndex, id, name });
        }
        return events;
      }
      if (type === 'content_block_delta') {
        const idx = typeof obj.index === 'number' ? obj.index : blockIndex;
        const delta = (obj.delta ?? {}) as Record<string, unknown>;
        const dt = String(delta.type ?? '');
        if (dt === 'text_delta') events.push({ type: 'text', delta: String(delta.text ?? '') });
        else if (dt === 'thinking_delta') events.push({ type: 'reasoning', delta: String(delta.thinking ?? '') });
        else if (dt === 'input_json_delta') inputs.set(idx, (inputs.get(idx) ?? '') + String(delta.partial_json ?? ''));
        return events;
      }
      if (type === 'content_block_stop') {
        const idx = typeof obj.index === 'number' ? obj.index : blockIndex;
        if (blockType === 'tool_use') {
          events.push({ type: 'tool_args', index: idx, delta: inputs.get(idx) ?? '{}' });
          inputs.delete(idx);
          names.delete(idx);
        }
        blockType = null;
        return events;
      }
      if (type === 'message_delta') {
        const delta = (obj.delta ?? {}) as Record<string, unknown>;
        const usage = (obj.usage ?? {}) as Record<string, unknown>;
        if (typeof delta.stop_reason === 'string') {
          stopReason =
            delta.stop_reason === 'max_tokens' ? 'length' : delta.stop_reason === 'tool_use' ? 'tool_use' : 'stop';
        }
        if (typeof delta.stop_sequence === 'string') stopSequence = delta.stop_sequence;
        if (typeof usage.output_tokens === 'number') outputTokens = usage.output_tokens;
        return events;
      }
      if (type === 'message_stop') {
        for (const [idx, json] of inputs.entries()) {
          if (names.has(idx)) events.push({ type: 'tool_args', index: idx, delta: json || '{}' });
        }
        inputs.clear();
        names.clear();
        events.push({ type: 'usage', input: inputTokens, output: outputTokens });
        events.push({ type: 'finish', reason: stopReason, stopSequence });
        finished = true;
      }
      return events;
    },
    end(): StreamEvent[] {
      if (finished) return [];
      const events: StreamEvent[] = [];
      if (!started) events.push({ type: 'start', id: '', model: '' });
      events.push({ type: 'usage', input: inputTokens, output: outputTokens });
      events.push({ type: 'finish', reason: stopReason, stopSequence });
      finished = true;
      return events;
    },
  };
}

export function createAnthropicStreamEncoder(inputTokens: number) {
  let started = false;
  let id = `msg_${Date.now().toString(36)}`;
  let model = '';
  let openBlock: 'text' | 'thinking' | 'tool_use' | null = null;
  let blockIndex = -1;
  const toolIds = new Map<number, { id: string; name: string; blockIndex: number }>();
  let lastUsage: Extract<StreamEvent, { type: 'usage' }> | undefined;
  let finish: Extract<StreamEvent, { type: 'finish' }> | undefined;
  const closeBlock = () => {
    if (!openBlock) return '';
    const out = sseEvent('content_block_stop', { type: 'content_block_stop', index: blockIndex });
    openBlock = null;
    return out;
  };
  const startBlock = (type: 'text' | 'thinking' | 'tool_use', init: Record<string, unknown>) => {
    if (openBlock === type) return '';
    const closed = closeBlock();
    blockIndex++;
    openBlock = type;
    return (
      closed +
      sseEvent('content_block_start', {
        type: 'content_block_start',
        index: blockIndex,
        content_block: { type, ...init },
      })
    );
  };
  const begin = () => {
    if (started) return '';
    started = true;
    return sseEvent('message_start', {
      type: 'message_start',
      message: {
        id,
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: inputTokens, output_tokens: 0 },
      },
    });
  };
  return {
    push(event: StreamEvent): string {
      if (event.type === 'error') {
        return sseEvent('error', { type: 'error', error: { type: event.kind, message: event.message } });
      }
      if (event.type === 'start') {
        if (event.id) id = event.id;
        model = event.model;
        return begin();
      }
      let out = begin();
      if (event.type === 'reasoning') {
        out += startBlock('thinking', { thinking: '', signature: '' });
        out += sseEvent('content_block_delta', {
          type: 'content_block_delta',
          index: blockIndex,
          delta: { type: 'thinking_delta', thinking: event.delta },
        });
      } else if (event.type === 'text') {
        out += startBlock('text', { text: '' });
        out += sseEvent('content_block_delta', {
          type: 'content_block_delta',
          index: blockIndex,
          delta: { type: 'text_delta', text: event.delta },
        });
      } else if (event.type === 'tool_start') {
        out += closeBlock();
        blockIndex++;
        openBlock = 'tool_use';
        toolIds.set(event.index, { id: event.id, name: event.name, blockIndex });
        out += sseEvent('content_block_start', {
          type: 'content_block_start',
          index: blockIndex,
          content_block: { type: 'tool_use', id: event.id, name: event.name, input: {} },
        });
      } else if (event.type === 'tool_args') {
        const tool = toolIds.get(event.index);
        if (tool) {
          out += sseEvent('content_block_delta', {
            type: 'content_block_delta',
            index: tool.blockIndex,
            delta: { type: 'input_json_delta', partial_json: event.delta },
          });
        }
      } else if (event.type === 'usage') lastUsage = event;
      else if (event.type === 'finish') finish = event;
      return out;
    },
    end(): string {
      let out = begin();
      out += closeBlock();
      out += sseEvent('message_delta', {
        type: 'message_delta',
        delta: {
          stop_reason: finish ? STOP_REASONS[finish.reason] : 'end_turn',
          stop_sequence: finish?.stopSequence ?? null,
        },
        usage: {
          input_tokens: lastUsage?.input ?? inputTokens,
          output_tokens: lastUsage?.output ?? 0,
        },
      });
      out += sseEvent('message_stop', { type: 'message_stop' });
      return out;
    },
  };
}
