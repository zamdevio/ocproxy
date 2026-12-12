import { flattenToolContent } from './body';

/**
 * The opencode zen gate speaks the OpenAI **Responses** API natively (the
 * official CLI posts `input` items to `/responses`); its `/chat/completions`
 * endpoint is a lossy compat layer that mis-validates tool results. So the
 * free lane converts the incoming chat body to a Responses request and maps
 * the Responses SSE back into chat-completions SSE for the client.
 */

export interface ResponsesInputItem {
  type: string;
  role?: string;
  content?: unknown;
  call_id?: string;
  name?: string;
  arguments?: string;
  output?: string;
  id?: string;
}

/** chat tools → Responses tools ({type:'function', name, …}). */
function toResponsesTools(tools: unknown): unknown[] | undefined {
  if (!Array.isArray(tools)) return undefined;
  const mapped = tools.map((tool) => {
    const t = tool as { type?: string; function?: { name?: string; description?: string; parameters?: unknown } };
    if (t?.type === 'function' && t.function?.name) {
      return {
        type: 'function',
        name: t.function.name,
        ...(t.function.description !== undefined ? { description: t.function.description } : {}),
        ...(t.function.parameters !== undefined ? { parameters: t.function.parameters } : {}),
      };
    }
    return tool;
  });
  return mapped.length ? mapped : undefined;
}

/** chat-completions body → Responses request body (`/responses`). */
export function chatToResponsesBody(json: Record<string, unknown>): Record<string, unknown> {
  const messages = (json.messages as Array<Record<string, unknown>> | undefined) ?? [];
  const input: ResponsesInputItem[] = [];
  for (const m of messages) {
    const role = String(m.role ?? 'user');
    if (role === 'tool') {
      const text = flattenToolContent(m.output ?? m.content);
      input.push({
        type: 'function_call_output',
        call_id: String(m.tool_call_id ?? ''),
        output: typeof text === 'string' ? text : JSON.stringify(text),
      });
      continue;
    }
    if (role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      // Assistant tool calls become one function_call item per entry; the
      // text content (usually empty) rides along as a message when present.
      const text = typeof m.content === 'string' ? m.content : '';
      if (text) input.push({ type: 'message', role: 'assistant', content: text });
      for (const call of m.tool_calls as Array<Record<string, unknown>>) {
        const fn = (call.function ?? {}) as { name?: unknown; arguments?: unknown };
        input.push({
          type: 'function_call',
          call_id: String(call.id ?? ''),
          name: String(fn.name ?? ''),
          arguments: typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? {}),
        });
      }
      continue;
    }
    const wireRole = role === 'system' ? 'developer' : role;
    const content =
      typeof m.content === 'string' ? m.content : m.content === undefined || m.content === null ? '' : m.content;
    input.push({ type: 'message', role: wireRole, content });
  }

  const maxTokens = Number(json.max_completion_tokens ?? json.max_tokens) || undefined;
  const tools = toResponsesTools(json.tools);

  return {
    model: json.model,
    input,
    stream: true,
    ...(maxTokens ? { max_output_tokens: maxTokens } : {}),
    ...(tools ? { tools } : {}),
  };
}

/** Map a Responses SSE event to zero or more chat-completions SSE payloads. */
export function responsesEventToChatChunks(
  event: Record<string, unknown>,
  state: { callCount: number; callIndexByItem: Map<string, number>; finished: boolean },
): Record<string, unknown>[] {
  const type = String(event.type ?? '');
  const base = { id: 'chatcmpl-responses', object: 'chat.completion.chunk', model: '' };
  const chunk = (delta: Record<string, unknown>, extra?: Record<string, unknown>) => ({
    ...base,
    created: Math.floor(Date.now() / 1000),
    choices: [{ index: 0, delta, finish_reason: null }],
    ...extra,
  });

  switch (type) {
    case 'response.output_item.added': {
      const item = (event.item ?? {}) as Record<string, unknown>;
      if (item.type === 'function_call') {
        const index = state.callCount++;
        if (typeof item.id === 'string') state.callIndexByItem.set(item.id, index);
        if (typeof event.output_index === 'number') state.callIndexByItem.set(String(event.output_index), index);
        return [
          chunk({
            tool_calls: [
              {
                index,
                id: String(item.call_id ?? item.id ?? ''),
                type: 'function',
                function: { name: String(item.name ?? ''), arguments: '' },
              },
            ],
          }),
        ];
      }
      if (item.type === 'message') {
        const first = state.callCount === 0;
        return first ? [chunk({ role: 'assistant', content: '' })] : [];
      }
      return [];
    }
    case 'response.output_text.delta':
      return [chunk({ content: String(event.delta ?? '') })];
    case 'response.reasoning_text.delta':
    case 'response.reasoning_summary_text.delta':
      return [chunk({ reasoning_content: String(event.delta ?? '') })];
    case 'response.function_call_arguments.delta': {
      const index = state.callIndexByItem.get(String(event.item_id ?? '')) ?? 0;
      return [chunk({ tool_calls: [{ index, function: { arguments: String(event.delta ?? '') } }] })];
    }
    case 'response.function_call_arguments.done': {
      const index = state.callIndexByItem.get(String(event.item_id ?? '')) ?? 0;
      const args = typeof event.arguments === 'string' ? event.arguments : undefined;
      return args === undefined ? [] : [chunk({ tool_calls: [{ index, function: { arguments: args } }] })];
    }
    case 'response.completed': {
      state.finished = true;
      const response = (event.response ?? {}) as Record<string, unknown>;
      const usage = response.usage as Record<string, unknown> | undefined;
      const mapped = usage
        ? {
            prompt_tokens: Number(usage.input_tokens ?? 0),
            completion_tokens: Number(usage.output_tokens ?? 0),
            total_tokens: Number(
              usage.total_tokens ?? Number(usage.input_tokens ?? 0) + Number(usage.output_tokens ?? 0),
            ),
          }
        : undefined;
      const hasCalls = state.callCount > 0;
      return [
        {
          ...base,
          created: Math.floor(Date.now() / 1000),
          choices: [{ index: 0, delta: {}, finish_reason: hasCalls ? 'tool_calls' : 'stop' }],
          ...(mapped ? { usage: mapped } : {}),
        },
        { done: '[DONE]' },
      ];
    }
    case 'response.failed':
    case 'error': {
      const err = (event.error ?? event.response ?? {}) as Record<string, unknown>;
      const message =
        (err.message as string) ?? JSON.stringify(((event.response ?? {}) as { error?: unknown }).error ?? event);
      return [{ error: { message, type: 'upstream_error', code: (err as { code?: unknown }).code ?? null } }];
    }
    default:
      return [];
  }
}

/**
 * Transform a Responses SSE stream into chat-completions SSE text.
 * Non-`data:` lines (heartbeats) pass through untouched.
 */
export function transformResponsesSseToChat(
  source: ReadableStream<Uint8Array>,
  model: string,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const state = { callCount: 0, callIndexByItem: new Map<string, number>(), finished: false };
  let buffer = '';

  const processChunk = (text: string): string => {
    let out = '';
    let sep = text.indexOf('\n');
    let rest = text;
    while (sep !== -1) {
      const line = rest.slice(0, sep).replace(/\r$/, '');
      rest = rest.slice(sep + 1);
      sep = rest.indexOf('\n');
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') {
        if (!state.finished) out += 'data: [DONE]\n\n';
        continue;
      }
      try {
        const event = JSON.parse(payload) as Record<string, unknown>;
        for (const chunk of responsesEventToChatChunks(event, state)) {
          if ('done' in chunk) out += 'data: [DONE]\n\n';
          else out += `data: ${JSON.stringify(chunk)}\n\n`;
        }
      } catch {
        /* keep-alive or malformed line */
      }
    }
    return out;
  };

  const reader = source.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      // Keep reading until at least one mapped line is emitted or the source
      // ends — returning empty-handed stalls some stream implementations.
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          if (buffer) {
            const tail = processChunk(`${buffer}\n`);
            if (tail) controller.enqueue(encoder.encode(tail));
          }
          if (!state.finished) controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const lastNewline = buffer.lastIndexOf('\n');
        if (lastNewline === -1) continue;
        const complete = buffer.slice(0, lastNewline + 1);
        buffer = buffer.slice(lastNewline + 1);
        const mapped = processChunk(complete);
        if (mapped) {
          controller.enqueue(encoder.encode(mapped));
          return;
        }
      }
    },
    cancel() {
      void source.cancel?.();
    },
  });
}

/** Aggregate a full Responses SSE text into one chat completion. */
export function aggregateResponsesText(text: string, model: string): Record<string, unknown> {
  const state = { callCount: 0, callIndexByItem: new Map<string, number>(), finished: false };
  const calls: Array<Record<string, unknown>> = [];
  let content = '';
  let reasoning = '';
  let usage: Record<string, unknown> | undefined;
  let finish: string | null = null;

  for (const line of text.split('\n')) {
    const s = line.trim();
    if (!s.startsWith('data:')) continue;
    const payload = s.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    let ev: Record<string, unknown>;
    try {
      ev = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      continue;
    }
    const type = String(ev.type ?? '');
    if (type === 'response.output_text.delta') content += String(ev.delta ?? '');
    else if (type === 'response.reasoning_text.delta' || type === 'response.reasoning_summary_text.delta')
      reasoning += String(ev.delta ?? '');
    else if (type === 'response.output_item.added') {
      const item = (ev.item ?? {}) as Record<string, unknown>;
      if (item.type === 'function_call') {
        const idx = state.callCount++;
        state.callIndexByItem.set(String(item.id ?? idx), idx);
        calls[idx] = {
          id: String(item.call_id ?? item.id ?? ''),
          type: 'function',
          function: { name: String(item.name ?? ''), arguments: '' },
        };
      }
    } else if (type === 'response.function_call_arguments.delta' || type === 'response.function_call_arguments.done') {
      const idx = state.callIndexByItem.get(String(ev.item_id ?? '')) ?? 0;
      const call = calls[idx] as { function: { arguments: string } } | undefined;
      if (call) call.function.arguments += String(ev.delta ?? '');
    } else if (type === 'response.completed') {
      const response = (ev.response ?? {}) as Record<string, unknown>;
      const u = response.usage as Record<string, unknown> | undefined;
      if (u) {
        usage = {
          prompt_tokens: Number(u.input_tokens ?? 0),
          completion_tokens: Number(u.output_tokens ?? 0),
          total_tokens: Number(u.total_tokens ?? Number(u.input_tokens ?? 0) + Number(u.output_tokens ?? 0)),
        };
      }
      finish = state.callCount > 0 ? 'tool_calls' : 'stop';
    }
  }

  const message: Record<string, unknown> = { role: 'assistant', content: content || null };
  if (reasoning) message.reasoning_content = reasoning;
  const toolCalls = calls.filter(Boolean);
  if (toolCalls.length) message.tool_calls = toolCalls;

  return {
    id: `chatcmpl-${Math.random().toString(16).slice(2, 26)}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message, finish_reason: finish ?? (toolCalls.length ? 'tool_calls' : 'stop') }],
    ...(usage ? { usage } : {}),
  };
}
