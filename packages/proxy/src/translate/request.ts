import { normalizeOpenaiMessages } from '../normalize';

export interface RequestTranslation<T = Record<string, unknown>> {
  body: T;
  dropped: string[];
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (part && typeof part === 'object' && (part as { type?: string }).type === 'text') {
        return String((part as { text?: unknown }).text ?? '');
      }
      return '';
    })
    .join('');
}

function isTextOnly(part: unknown): boolean {
  return Boolean(part) && typeof part === 'object' && (part as { type?: string }).type === 'text';
}

function convertToolChoice(value: unknown, dropped: string[]): unknown {
  if (!value || typeof value !== 'object') return value ?? 'auto';
  const choice = value as Record<string, unknown>;
  const kind = choice.type;
  if (kind === 'disable_parallel_tool_use') return 'auto';
  if (kind === 'auto') return 'auto';
  if (kind === 'any') return 'required';
  if (kind === 'tool') {
    const name = (choice.name ?? (choice.tool as Record<string, unknown> | undefined)?.name) as string | undefined;
    return name ? { type: 'function', function: { name } } : 'auto';
  }
  dropped.push(`tool_choice:${String(kind ?? 'unknown')}`);
  return 'auto';
}

function convertTools(tools: unknown, dropped: string[]): unknown[] {
  if (!Array.isArray(tools)) return [];
  const out: unknown[] = [];
  for (const tool of tools) {
    if (!tool || typeof tool !== 'object') continue;
    const row = tool as Record<string, unknown>;
    const kind = row.type;
    if (kind !== undefined && kind !== 'custom') {
      dropped.push(`tool:${String((row.name as string) ?? kind)} (server tool)`);
      continue;
    }
    out.push({
      type: 'function',
      function: {
        name: row.name,
        description: row.description,
        parameters: row.input_schema ?? { type: 'object', properties: {} },
      },
    });
  }
  return out;
}

function imagePart(part: Record<string, unknown>, dropped: string[], where: string): unknown | null {
  const source = part.source;
  if (!source || typeof source !== 'object') {
    dropped.push(`${where}: unsupported image source`);
    return null;
  }
  const src = source as Record<string, unknown>;
  if (src.type === 'base64') {
    const mediaType = String(src.media_type ?? 'image/png');
    const data = String(src.data ?? '');
    return { type: 'image_url', image_url: { url: `data:${mediaType};base64,${data}` } };
  }
  if (src.type === 'url') return { type: 'image_url', image_url: { url: String(src.url ?? '') } };
  dropped.push(`${where}: unsupported image source ${String(src.type)}`);
  return null;
}

function convertBlocks(content: unknown, role: string, dropped: string[], where: string): string | unknown[] {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: unknown[] = [];
  for (const raw of content) {
    if (!raw || typeof raw !== 'object') continue;
    const part = raw as Record<string, unknown>;
    const type = part.type;
    if (type === 'text') parts.push({ type: 'text', text: String(part.text ?? '') });
    else if (type === 'image') {
      const converted = imagePart(part, dropped, where);
      if (converted) parts.push(converted);
    } else if (type === 'tool_use' || type === 'tool_result') {
      // Handled as OpenAI tool_calls / role:'tool' turns in convertMessages.
    } else if (type === 'thinking' || type === 'redacted_thinking') {
      dropped.push(`${where}: ${String(type)}`);
    } else if (type === 'document') {
      dropped.push(`${where}: document (PDF)`);
    } else {
      dropped.push(`${where}: content block ${String(type ?? 'unknown')}`);
    }
  }
  if (role === 'assistant') return textOf(parts);
  return parts.length === 1 && isTextOnly(parts[0]) ? String((parts[0] as { text: string }).text) : parts;
}

function convertMessages(messages: unknown, dropped: string[]): unknown[] {
  if (!Array.isArray(messages)) return [];
  const out: unknown[] = [];
  for (let i = 0; i < messages.length; i++) {
    const raw = messages[i];
    if (!raw || typeof raw !== 'object') continue;
    const msg = raw as Record<string, unknown>;
    const role = msg.role === 'assistant' ? 'assistant' : 'user';
    const where = `messages[${i}]`;
    const blocks = Array.isArray(msg.content) ? msg.content : [];

    // Tool results go first as role:'tool' turns, before any user text in the
    // same Anthropic message.
    for (const block of blocks) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (b.type !== 'tool_result') continue;
      let content = b.content;
      if (b.is_error === true) content = `Error: ${textOf(content)}`;
      out.push({
        role: 'tool',
        tool_call_id: String(b.tool_use_id ?? ''),
        content: typeof content === 'string' ? content : JSON.stringify(content ?? ''),
      });
    }

    const toolUses = blocks.filter(
      (b): b is Record<string, unknown> =>
        Boolean(b) && typeof b === 'object' && (b as Record<string, unknown>).type === 'tool_use',
    );
    const textContent = convertBlocks(msg.content, role, dropped, where);
    const turn: Record<string, unknown> = { role, content: textContent };

    if (toolUses.length > 0) {
      turn.content = textOf(textContent) || null;
      turn.tool_calls = toolUses.map((b) => ({
        id: String(b.id ?? ''),
        type: 'function',
        function: {
          name: String(b.name ?? ''),
          arguments: JSON.stringify(b.input ?? {}),
        },
      }));
    }
    // Drop empty assistant turns with no tool calls; a tool_result-only user
    // turn was already expressed as role:'tool' messages, so skip its empty
    // wrapper instead of emitting `content: []`.
    if (role === 'assistant' && !turn.tool_calls && !turn.content) continue;
    if (role === 'user' && Array.isArray(turn.content) && turn.content.length === 0) continue;
    out.push(turn);
  }
  return normalizeOpenaiMessages(out).messages;
}

/** Convert an Anthropic Messages request body to OpenAI Chat Completions shape. */
export function anthropicToOpenai(body: Record<string, unknown>, opts?: { stream?: boolean }): RequestTranslation {
  const dropped: string[] = [];
  const messages: unknown[] = [];
  const system = body.system;

  if (typeof system === 'string' && system) messages.push({ role: 'system', content: system });
  else if (Array.isArray(system)) {
    const text = textOf(system);
    if (text) messages.push({ role: 'system', content: text });
    for (const block of system) {
      if (block && typeof block === 'object' && (block as Record<string, unknown>).type !== 'text') {
        dropped.push(`system:${String((block as Record<string, unknown>).type ?? 'unknown')}`);
      }
    }
  }
  messages.push(...convertMessages(body.messages, dropped));

  const out: Record<string, unknown> = {
    model: body.model,
    messages,
    max_tokens: body.max_tokens,
  };

  if (body.stream === true || opts?.stream === true) {
    out.stream = true;
    out.stream_options = { include_usage: true };
  }
  if (body.temperature !== undefined) out.temperature = body.temperature;
  if (body.top_p !== undefined) out.top_p = body.top_p;
  if (Array.isArray(body.stop_sequences)) {
    const stop = body.stop_sequences.filter((s): s is string => typeof s === 'string').slice(0, 4);
    if (stop.length) out.stop = stop;
    if (body.stop_sequences.length > 4) dropped.push(`stop_sequences: kept first 4 of ${body.stop_sequences.length}`);
  }
  if (body.tools !== undefined) {
    out.tools = convertTools(body.tools, dropped);
    out.tool_choice = convertToolChoice(body.tool_choice, dropped);
    if (body.tool_choice && typeof body.tool_choice === 'object') {
      const disable = (body.tool_choice as Record<string, unknown>).disable_parallel_tool_use;
      if (disable === true) out.parallel_tool_calls = false;
    }
  }
  if (body.metadata && typeof body.metadata === 'object') {
    const user = (body.metadata as Record<string, unknown>).user_id;
    if (typeof user === 'string') out.user = user;
    dropped.push('metadata');
  }
  if (body.top_k !== undefined) dropped.push('top_k');
  if (body.cache_control !== undefined) dropped.push('cache_control');
  const thinking = body.thinking as Record<string, unknown> | undefined;
  if (thinking && typeof thinking === 'object') {
    const budget = Number(thinking.budget_tokens ?? 0);
    out.reasoning_effort = budget <= 4096 ? 'low' : budget <= 16384 ? 'medium' : 'high';
  }

  return { body: out, dropped };
}
