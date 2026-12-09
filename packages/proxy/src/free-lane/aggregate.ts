/**
 * Aggregate the forced upstream SSE stream into one OpenAI-style chat
 * completion for clients that asked for `stream: false`. Ported from the
 * legacy impostor's `aggregate`.
 */

export interface AggregateResult {
  id: string;
  object: 'chat.completion';
  created: number;
  model: string;
  choices: Array<{ index: number; message: Record<string, unknown>; finish_reason: string | null }>;
  usage?: Record<string, unknown>;
}

const HEX = '0123456789abcdef';

function rand(chars: string, n: number): string {
  const out = new Array(n);
  const buf = crypto.getRandomValues(new Uint8Array(n));
  for (let i = 0; i < n; i++) out[i] = chars[(buf[i] as number) % chars.length] as string;
  return out.join('');
}

export function aggregateStream(text: string, model: string): AggregateResult {
  let content = '';
  let reasoning = '';
  let finish: string | null = null;
  let usage: Record<string, unknown> | undefined;
  const calls: Record<string, unknown>[] = [];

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
    if (ev.usage) usage = ev.usage as Record<string, unknown>;
    const choice = (ev.choices as Array<Record<string, unknown>> | undefined)?.[0];
    const delta = (choice?.delta ?? {}) as Record<string, unknown>;
    if (typeof delta.content === 'string') content += delta.content;
    if (typeof delta.reasoning_content === 'string') reasoning += delta.reasoning_content;
    if (Array.isArray(delta.tool_calls)) {
      for (const c of delta.tool_calls as Array<Record<string, unknown>>) {
        const i = typeof c.index === 'number' ? c.index : calls.length;
        if (!calls[i]) calls[i] = { id: '', type: 'function', function: { name: '', arguments: '' } };
        const call = calls[i] as {
          id?: unknown;
          type?: unknown;
          function: { name: string; arguments: string };
        };
        if (c.id) call.id = c.id;
        const fn = c.function as Record<string, unknown> | undefined;
        if (fn?.name) call.function.name += fn.name;
        if (fn?.arguments) call.function.arguments += fn.arguments;
      }
    }
    if (choice?.finish_reason) finish = choice.finish_reason as string;
  }

  const message: Record<string, unknown> = { role: 'assistant', content: content || null };
  if (reasoning) message.reasoning_content = reasoning;
  const toolCalls = calls.filter(Boolean);
  if (toolCalls.length) message.tool_calls = toolCalls;

  return {
    id: `chatcmpl-${rand('0123456789abcdef', 24)}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message, finish_reason: finish ?? (toolCalls.length ? 'tool_calls' : 'stop') }],
    ...(usage ? { usage } : {}),
  };
}
