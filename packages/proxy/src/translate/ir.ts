import type { FormatType } from '@ocproxy/core';
import { normalizeOpenaiMessages } from '../normalize';

export interface RequestTranslation<T = Record<string, unknown>> {
  body: T;
  dropped: string[];
}

/** Optional request context carried alongside a decoded body (URL for Gemini model recovery). */
export interface RequestDecodeOptions {
  stream?: boolean;
  url?: string;
  /** Authoritative model after provider-prefix stripping. */
  model?: string;
}

/** Provider-neutral request shape. Every client format decodes here, every upstream encodes from here. */
export interface CanonicalRequest {
  model?: unknown;
  messages: unknown[];
  system?: unknown;
  tools?: unknown[];
  toolChoice?: unknown;
  maxTokens?: unknown;
  temperature?: unknown;
  topP?: unknown;
  stop?: unknown[];
  stream: boolean;
  reasoningEffort?: unknown;
  parallelToolCalls?: unknown;
  user?: unknown;
  topK?: unknown;
  seed?: unknown;
  presencePenalty?: unknown;
  frequencyPenalty?: unknown;
  responseFormat?: unknown;
  candidateCount?: unknown;
  dropped: string[];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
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

function textOfParts(parts: unknown, skipThought = false): string {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) => {
      const p = asRecord(part);
      if (skipThought && (p.thought === true || p.thoughtSignature !== undefined)) return '';
      return typeof p.text === 'string' ? p.text : '';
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

function convertAnthropicMessages(messages: unknown, dropped: string[]): unknown[] {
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

/** Decode an Anthropic Messages request body directly into the canonical request IR. */
export function decodeAnthropicRequest(body: Record<string, unknown>, opts?: RequestDecodeOptions): CanonicalRequest {
  const dropped: string[] = [];
  let system: unknown;
  const rawSystem = body.system;
  if (typeof rawSystem === 'string' && rawSystem) system = rawSystem;
  else if (Array.isArray(rawSystem)) {
    const text = textOf(rawSystem);
    if (text) system = text;
    for (const block of rawSystem) {
      if (block && typeof block === 'object' && (block as Record<string, unknown>).type !== 'text') {
        dropped.push(`system:${String((block as Record<string, unknown>).type ?? 'unknown')}`);
      }
    }
  }

  const messages = convertAnthropicMessages(body.messages, dropped);

  let stop: string[] | undefined;
  if (Array.isArray(body.stop_sequences)) {
    stop = body.stop_sequences.filter((item): item is string => typeof item === 'string').slice(0, 4);
    if (body.stop_sequences.length > 4) {
      dropped.push(`stop_sequences: kept first 4 of ${body.stop_sequences.length}`);
    }
  }

  let toolChoice: unknown;
  let parallelToolCalls: unknown;
  let tools: unknown[] | undefined;
  if (body.tools !== undefined) {
    tools = convertTools(body.tools, dropped);
    toolChoice = convertToolChoice(body.tool_choice, dropped);
    if (body.tool_choice && typeof body.tool_choice === 'object') {
      if ((body.tool_choice as Record<string, unknown>).disable_parallel_tool_use === true) {
        parallelToolCalls = false;
      }
    }
  }

  let user: unknown;
  if (body.metadata && typeof body.metadata === 'object') {
    const value = (body.metadata as Record<string, unknown>).user_id;
    if (typeof value === 'string') user = value;
    dropped.push('metadata');
  }
  if (body.cache_control !== undefined) dropped.push('cache_control');

  let reasoningEffort: unknown;
  const thinking = body.thinking as Record<string, unknown> | undefined;
  if (thinking && typeof thinking === 'object') {
    const budget = Number(thinking.budget_tokens ?? 0);
    reasoningEffort = budget <= 4096 ? 'low' : budget <= 16384 ? 'medium' : 'high';
  }

  return {
    model: body.model,
    messages,
    system,
    tools,
    toolChoice,
    maxTokens: body.max_tokens,
    temperature: body.temperature,
    topP: body.top_p,
    stop,
    stream: body.stream === true || opts?.stream === true,
    reasoningEffort,
    parallelToolCalls,
    user,
    topK: body.top_k,
    dropped,
  };
}

/** Decode an OpenAI Chat Completions request body into the canonical request IR. */
export function decodeOpenaiRequest(body: Record<string, unknown>, opts?: RequestDecodeOptions): CanonicalRequest {
  const dropped: string[] = [];
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system: unknown[] = [];
  const rest: unknown[] = [];
  for (const msg of messages) {
    const row = asRecord(msg);
    if (row.role === 'system' || row.role === 'developer') system.push(row.content);
    else rest.push(msg);
  }
  for (const key of [
    'logprobs',
    'top_logprobs',
    'modalities',
    'audio',
    'prediction',
    'store',
    'service_tier',
    'metadata',
  ]) {
    if (body[key] !== undefined) dropped.push(key);
  }
  return {
    model: body.model,
    messages: rest,
    system: system.length > 0 ? (system.length === 1 ? system[0] : system) : undefined,
    tools: Array.isArray(body.tools) ? body.tools : undefined,
    toolChoice: body.tool_choice,
    maxTokens: body.max_tokens ?? body.max_completion_tokens,
    temperature: body.temperature,
    topP: body.top_p,
    stop: typeof body.stop === 'string' ? [body.stop] : Array.isArray(body.stop) ? body.stop : undefined,
    stream: body.stream === true || opts?.stream === true,
    reasoningEffort: body.reasoning_effort,
    parallelToolCalls: body.parallel_tool_calls,
    user: body.user,
    topK: body.top_k,
    seed: body.seed,
    presencePenalty: body.presence_penalty,
    frequencyPenalty: body.frequency_penalty,
    responseFormat: body.response_format,
    candidateCount: body.n,
    dropped,
  };
}

/** Decode a Gemini generateContent request body into the canonical request IR. */
export function decodeGeminiRequest(body: Record<string, unknown>, opts?: RequestDecodeOptions): CanonicalRequest {
  const dropped: string[] = [];
  const messages: unknown[] = [];
  let system: unknown[] | undefined;
  const toolNames = new Map<string, string>();
  const contents = Array.isArray(body.contents) ? body.contents : [];
  for (let ci = 0; ci < contents.length; ci++) {
    const row = asRecord(contents[ci]);
    const role: 'user' | 'assistant' | 'system' =
      row.role === 'model' ? 'assistant' : row.role === 'system' ? 'system' : 'user';
    const parts = Array.isArray(row.parts) ? row.parts : [];
    const text = textOfParts(parts, true);
    const richParts: unknown[] = [];

    const toolCalls = parts
      .filter((p) => asRecord(p).functionCall !== undefined)
      .map((p, idx) => {
        const call = asRecord(asRecord(p).functionCall);
        const name = String(call.name ?? '');
        const id = typeof call.id === 'string' && call.id ? call.id : `call_${name}_${ci}_${idx}`;
        if (name) toolNames.set(id, name);
        return {
          id,
          type: 'function',
          function: { name, arguments: JSON.stringify(call.args ?? {}) },
        };
      });
    const toolResults = parts
      .filter((p) => asRecord(p).functionResponse !== undefined)
      .map((p, idx) => {
        const res = asRecord(asRecord(p).functionResponse);
        const name = typeof res.name === 'string' ? res.name : undefined;
        // Gemini functionResponse has no call id; match by name to the pending call.
        let id = typeof res.id === 'string' ? res.id : '';
        if (!id) {
          for (const [candidateId, candidateName] of [...toolNames.entries()].reverse()) {
            if (candidateName === name) {
              id = candidateId;
              toolNames.delete(candidateId);
              break;
            }
          }
        }
        return { role: 'tool', tool_call_id: id, content: JSON.stringify(res.response ?? '') };
      });
    messages.push(...toolResults);
    if (toolCalls.length > 0) {
      messages.push({ role: 'assistant', content: text || null, tool_calls: toolCalls });
      continue;
    }
    if (role === 'system') {
      if (!system) system = [];
      if (text) system.push(text);
    }
    for (const part of parts) {
      const p = asRecord(part);
      if (typeof p.inlineData === 'object' && p.inlineData !== null) {
        const d = asRecord(p.inlineData);
        const mime = String(d.mimeType ?? 'image/png');
        richParts.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${String(d.data ?? '')}` } });
      } else if (typeof p.fileData === 'object' && p.fileData !== null) {
        const d = asRecord(p.fileData);
        if (String(d.mimeType ?? '').startsWith('image/')) {
          richParts.push({ type: 'image_url', image_url: { url: String(d.fileUrl ?? '') } });
        } else {
          dropped.push(`gemini:fileData ${String(d.mimeType ?? 'unknown')}`);
        }
      } else if (p.thought === true || p.thoughtSignature !== undefined) {
        dropped.push('gemini:thought');
      } else if (p.executableCode !== undefined || p.codeExecutionResult !== undefined) {
        dropped.push('gemini:codeExecution');
      }
    }
    if (richParts.length) {
      messages.push({ role, content: text ? [{ type: 'text', text }, ...richParts] : richParts });
    } else if (role !== 'system' && text) {
      messages.push({ role, content: text });
    }
  }

  let tools: unknown[] | undefined;
  if (body.tools !== undefined) {
    const toolList = Array.isArray(body.tools) ? body.tools : [];
    const functions: unknown[] = [];
    for (const raw of toolList) {
      const tool = asRecord(raw);
      const decls = Array.isArray(tool.functionDeclarations) ? tool.functionDeclarations : [];
      for (const rawDecl of decls) {
        const fn = asRecord(rawDecl);
        if (fn.name === undefined) {
          dropped.push('gemini:functionDeclaration without name');
          continue;
        }
        functions.push({
          type: 'function',
          function: { name: fn.name, description: fn.description, parameters: fn.parameters },
        });
      }
      for (const key of Object.keys(tool)) {
        if (key !== 'functionDeclarations') dropped.push(`gemini:tool:${key}`);
      }
    }
    if (functions.length) tools = functions;
  }

  let toolChoice: unknown;
  if (body.toolConfig !== undefined) {
    const tc = asRecord(body.toolConfig);
    for (const key of Object.keys(tc)) {
      if (key !== 'functionCallingConfig') dropped.push(`gemini:toolConfig.${key}`);
    }
    const fcc = asRecord(tc.functionCallingConfig);
    for (const key of Object.keys(fcc)) {
      if (key !== 'mode' && key !== 'allowedFunctionNames') {
        dropped.push(`gemini:toolConfig.functionCallingConfig.${key}`);
      }
    }
    const mode = typeof fcc.mode === 'string' ? fcc.mode.toUpperCase() : '';
    const names = Array.isArray(fcc.allowedFunctionNames)
      ? fcc.allowedFunctionNames.filter((item): item is string => typeof item === 'string')
      : [];
    if (mode === 'ANY' || mode === 'VALIDATED') {
      if (names.length === 1) toolChoice = { type: 'function', function: { name: names[0] } };
      else {
        toolChoice = mode === 'ANY' ? 'required' : 'auto';
        if (names.length > 1) dropped.push('gemini:toolConfig.allowedFunctionNames (multiple)');
      }
    } else if (mode === 'NONE') toolChoice = 'none';
    else if (mode === 'AUTO' || mode === '') toolChoice = 'auto';
    else dropped.push(`gemini:toolConfig.mode=${mode}`);
  }

  if (body.systemInstruction !== undefined) {
    const instruction = asRecord(body.systemInstruction);
    const parts = Array.isArray(instruction.parts) ? instruction.parts : [];
    const text = textOfParts(parts);
    if (text) {
      if (!system) system = [];
      system.push(text);
    }
  }

  // Real Gemini SDKs put the model in the URL, not the JSON body.
  let model = opts?.model || (typeof body.model === 'string' ? body.model.split('/').at(-1) : undefined);
  if (!model && opts?.url) {
    const match = /\/models\/(.+):(generateContent|streamGenerateContent)(?:$|\?)/.exec(opts.url);
    if (match?.[1]) model = decodeURIComponent(match[1]);
  }

  const config = asRecord(body.generationConfig);
  if (body.generationConfig && typeof body.generationConfig === 'object') {
    for (const key of Object.keys(config)) {
      if (
        ![
          'maxOutputTokens',
          'temperature',
          'topP',
          'topK',
          'stopSequences',
          'candidateCount',
          'seed',
          'presencePenalty',
          'frequencyPenalty',
          'responseMimeType',
          'responseSchema',
        ].includes(key)
      ) {
        dropped.push(`gemini:generationConfig.${key}`);
      }
    }
  }
  let responseFormat: unknown;
  if (config.responseSchema !== undefined) {
    responseFormat = { type: 'json_schema', json_schema: { schema: config.responseSchema } };
  } else if (config.responseMimeType === 'application/json') {
    responseFormat = { type: 'json_object' };
  } else if (typeof config.responseMimeType === 'string' && config.responseMimeType !== 'text/plain') {
    dropped.push(`gemini:generationConfig.responseMimeType=${config.responseMimeType}`);
  }
  for (const key of ['cachedContent', 'safetySettings', 'labels']) {
    if (body[key] !== undefined) dropped.push(`gemini:${key}`);
  }

  return {
    model,
    messages,
    system: system?.length ? (system.length === 1 ? system[0] : system) : undefined,
    tools,
    toolChoice,
    maxTokens: config.maxOutputTokens,
    temperature: config.temperature,
    topP: config.topP,
    stop: Array.isArray(config.stopSequences) ? config.stopSequences : undefined,
    stream: opts?.stream === true,
    topK: config.topK,
    seed: config.seed,
    presencePenalty: config.presencePenalty,
    frequencyPenalty: config.frequencyPenalty,
    responseFormat,
    candidateCount: config.candidateCount,
    dropped,
  };
}

/** Decode any client format into the canonical request IR. */
export function decodeRequest(
  format: FormatType,
  body: Record<string, unknown>,
  opts?: RequestDecodeOptions,
): CanonicalRequest {
  switch (format) {
    case 'anthropic':
      return decodeAnthropicRequest(body, opts);
    case 'openai':
      return decodeOpenaiRequest(body, opts);
    case 'gemini':
      return decodeGeminiRequest(body, opts);
    default: {
      const exhaustive: never = format;
      return exhaustive;
    }
  }
}

function encodeOpenaiRequest(ir: CanonicalRequest, dropped: string[]): Record<string, unknown> {
  const openaiMessages = ir.messages.map((raw) => {
    const msg = asRecord(raw);
    if (Array.isArray(msg.content)) {
      return {
        ...msg,
        content: msg.content.map((block) => {
          const b = asRecord(block);
          if (b.type === 'image' || b.source !== undefined) {
            const src = asRecord(b.source);
            if (src.type === 'base64') {
              return {
                type: 'image_url',
                image_url: { url: `data:${String(src.media_type ?? 'image/png')};base64,${String(src.data ?? '')}` },
              };
            }
            if (src.type === 'url') return { type: 'image_url', image_url: { url: String(src.url ?? '') } };
          }
          return block;
        }),
      };
    }
    return msg;
  });
  const out: Record<string, unknown> = { messages: openaiMessages };
  if (ir.model !== undefined) out.model = ir.model;
  if (ir.system !== undefined) {
    const system = Array.isArray(ir.system) ? ir.system : [ir.system];
    const entries = system
      .map((content) => (typeof content === 'string' ? content : textOf(content)))
      .filter((content) => content !== '')
      .map((content) => ({ role: 'system', content }));
    out.messages = [...entries, ...ir.messages];
  }
  out.messages = normalizeOpenaiMessages(out.messages as unknown[]).messages;
  if (ir.maxTokens !== undefined) out.max_tokens = ir.maxTokens;
  if (ir.temperature !== undefined) out.temperature = ir.temperature;
  if (ir.topP !== undefined) out.top_p = ir.topP;
  if (ir.stop?.length) out.stop = ir.stop.slice(0, 4);
  if (ir.topK !== undefined) dropped.push('top_k');
  if (ir.seed !== undefined) out.seed = ir.seed;
  if (ir.presencePenalty !== undefined) out.presence_penalty = ir.presencePenalty;
  if (ir.frequencyPenalty !== undefined) out.frequency_penalty = ir.frequencyPenalty;
  if (ir.responseFormat !== undefined) out.response_format = ir.responseFormat;
  if (ir.candidateCount !== undefined) out.n = ir.candidateCount;
  if (ir.tools !== undefined) out.tools = ir.tools;
  if (ir.toolChoice !== undefined) out.tool_choice = ir.toolChoice;
  if (ir.parallelToolCalls !== undefined) out.parallel_tool_calls = ir.parallelToolCalls;
  if (ir.reasoningEffort !== undefined) out.reasoning_effort = ir.reasoningEffort;
  if (ir.user !== undefined) out.user = ir.user;
  if (ir.stream) {
    out.stream = true;
    out.stream_options = { include_usage: true };
  }
  return out;
}

function encodeAnthropicRequest(ir: CanonicalRequest, dropped: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = { messages: ir.messages, max_tokens: ir.maxTokens ?? 8192 };
  if (ir.model !== undefined) out.model = ir.model;
  if (ir.system !== undefined) {
    const system = Array.isArray(ir.system) ? ir.system : [ir.system];
    const blocks = system
      .map((content) => ({
        type: 'text',
        text: typeof content === 'string' ? content : textOf(content),
      }))
      .filter((block) => block.text !== '');
    if (blocks.length) out.system = blocks;
  }
  if (ir.temperature !== undefined) out.temperature = ir.temperature;
  if (ir.topP !== undefined) out.top_p = ir.topP;
  if (ir.topK !== undefined) out.top_k = ir.topK;
  if (ir.stop?.length) out.stop_sequences = ir.stop;
  if (ir.stream) out.stream = true;
  if (ir.responseFormat !== undefined) dropped.push('response_format');
  if (ir.seed !== undefined) dropped.push('seed');
  if (ir.presencePenalty !== undefined) dropped.push('presence_penalty');
  if (ir.frequencyPenalty !== undefined) dropped.push('frequency_penalty');
  if (ir.candidateCount !== undefined) dropped.push('n');
  let toolCallsFromOpenai = 0;
  const messages: unknown[] = [];
  for (const raw of ir.messages) {
    const msg = asRecord(raw);
    if (msg.role === 'tool') {
      const content = msg.content;
      const toolText =
        typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? textOf(content) || JSON.stringify(content)
            : JSON.stringify(content ?? '');
      messages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: String(msg.tool_call_id ?? ''),
            content: toolText,
          },
        ],
      });
      continue;
    }
    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
      const content: unknown[] = [];
      const text =
        typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content) ? textOf(msg.content) : '';
      if (text) content.push({ type: 'text', text });
      const toolUses = msg.tool_calls.map((rawCall, idx) => {
        const call = asRecord(rawCall);
        const fn = asRecord(call.function);
        let input: unknown = {};
        if (typeof fn.arguments === 'string') {
          try {
            input = fn.arguments ? JSON.parse(fn.arguments) : {};
          } catch {
            dropped.push(`tool_call:${String(fn.name ?? 'unknown')}: invalid JSON arguments`);
          }
        } else if (fn.arguments !== undefined) {
          input = fn.arguments;
        }
        return { type: 'tool_use', id: String(call.id ?? ''), name: String(fn.name ?? ''), input };
      });
      toolCallsFromOpenai += toolUses.length;
      messages.push({ role: 'assistant', content: [...content, ...toolUses] });
      continue;
    }
    if (Array.isArray(msg.content)) {
      const converted: unknown[] = [];
      for (const block of msg.content) {
        const b = asRecord(block);
        const type = b.type;
        if (type === 'text' || typeof b.text === 'string') {
          const text = String(b.text ?? '');
          if (text !== '') converted.push({ type: 'text', text });
        } else if (type === 'image_url' || b.image_url !== undefined) {
          const url = String(asRecord(b.image_url).url ?? '');
          const match = /^data:([^;,]+);base64,(.*)$/s.exec(url);
          if (match) {
            converted.push({ type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } });
          } else if (url) {
            converted.push({ type: 'image', source: { type: 'url', url } });
          } else {
            dropped.push('anthropic:image_url empty');
          }
        } else {
          dropped.push(`anthropic:content block ${String(type ?? 'unknown')}`);
        }
      }
      if (converted.length === 0) continue;
      messages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: converted });
      continue;
    }
    if (msg.role === 'assistant') {
      if (typeof msg.content === 'string' && msg.content !== '') {
        messages.push({ role: 'assistant', content: msg.content });
      }
      continue;
    }
    messages.push({
      role: 'user',
      content: typeof msg.content === 'string' ? msg.content : msg.content == null ? ' ' : msg.content,
    });
  }
  // Anthropic requires alternating user/assistant turns; parallel tool
  // results arrive as consecutive tool messages and must share one user turn.
  const merged: Array<Record<string, unknown>> = [];
  const blocksOf = (content: unknown): unknown[] => {
    if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
    if (Array.isArray(content)) return content;
    return [];
  };
  for (const message of messages as Array<Record<string, unknown>>) {
    const last = merged[merged.length - 1];
    if (last && last.role === message.role) {
      last.content = [...blocksOf(last.content), ...blocksOf(message.content)];
    } else {
      merged.push({ ...message });
    }
  }
  out.messages = merged;
  if (ir.tools !== undefined) {
    const tools: unknown[] = [];
    for (const raw of ir.tools) {
      const tool = asRecord(raw);
      const fn = asRecord(tool.function);
      if (tool.type !== undefined && tool.type !== 'function') {
        dropped.push(`tool:${String(fn.name ?? tool.type)} (server tool)`);
        continue;
      }
      const name = typeof fn.name === 'string' ? fn.name : '';
      if (!name) {
        dropped.push('tool:function without name');
        continue;
      }
      tools.push({ name, description: fn.description, input_schema: fn.parameters ?? { type: 'object' } });
    }
    out.tools = tools;
  }
  if (toolCallsFromOpenai && ir.toolChoice === undefined) out.tool_choice = { type: 'auto' };
  if (ir.toolChoice !== undefined && ir.toolChoice !== 'auto') {
    const choice = ir.toolChoice;
    if (choice === 'required') out.tool_choice = { type: 'any' };
    else if (choice === 'none') dropped.push('tool_choice:none');
    else if (typeof choice === 'object') {
      const named = asRecord(asRecord(choice).function).name;
      if (typeof named === 'string') out.tool_choice = { type: 'tool', name: named };
      else dropped.push('tool_choice:object');
    } else dropped.push(`tool_choice:${String(choice)}`);
  }
  return out;
}

/** Convert canonical messages into Gemini `contents` and systemInstruction parts. */
function geminiContents(ir: CanonicalRequest, dropped: string[]): { contents: unknown[]; systemParts: unknown[] } {
  const contents: unknown[] = [];
  const systemParts: unknown[] = [];
  const push = (role: 'user' | 'model', parts: unknown[]) => {
    if (!parts.length) return;
    const last = contents[contents.length - 1] as { role: string; parts: unknown[] } | undefined;
    if (last?.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  };
  const system = ir.system !== undefined ? (Array.isArray(ir.system) ? ir.system : [ir.system]) : [];
  const systemText = system
    .map((item) => (typeof item === 'string' ? item : textOf(item)))
    .filter(Boolean)
    .join('\n');
  if (systemText) systemParts.push({ text: systemText });

  const pendingResults = new Map<string, string>();
  const callNames = new Map<string, string>();
  for (const raw of ir.messages) {
    const row = asRecord(raw);
    if (row.role === 'system') {
      const text = typeof row.content === 'string' ? row.content : textOf(row.content);
      if (text) systemParts.push({ text });
      continue;
    }
    const role: 'user' | 'model' = row.role === 'assistant' ? 'model' : 'user';
    if (row.role === 'tool') {
      const callId = String(row.tool_call_id ?? '');
      const name = pendingResults.get(callId) ?? callNames.get(callId);
      const content = row.content;
      let response: Record<string, unknown>;
      if (typeof content === 'string') {
        try {
          const parsed: unknown = JSON.parse(content);
          response =
            parsed && typeof parsed === 'object' && !Array.isArray(parsed)
              ? (parsed as Record<string, unknown>)
              : { result: parsed };
        } catch {
          response = { result: content };
        }
      } else if (content && typeof content === 'object' && !Array.isArray(content)) {
        response = content as Record<string, unknown>;
      } else {
        response = { result: content ?? '' };
      }
      push('user', [{ functionResponse: { ...(name ? { name } : {}), response } }]);
      continue;
    }
    const parts: unknown[] = [];
    if (typeof row.content === 'string') {
      if (row.content) parts.push({ text: row.content });
    } else if (Array.isArray(row.content)) {
      for (const block of row.content) {
        const b = asRecord(block);
        const type = b.type;
        if (type === 'text' || typeof b.text === 'string') {
          const text = String(b.text ?? '');
          if (text) parts.push({ text });
        } else if (type === 'image_url' || b.image_url !== undefined) {
          const url = String(asRecord(b.image_url).url ?? '');
          const match = /^data:([^;,]+);base64,(.*)$/s.exec(url);
          if (match) {
            parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
          } else if (url) {
            parts.push({ fileData: { mimeType: 'image/png', fileUrl: url } });
          } else {
            dropped.push('gemini:image_url empty');
          }
        } else {
          dropped.push(`gemini:content block ${String(type ?? 'unknown')}`);
        }
      }
    }
    const toolCalls = Array.isArray(row.tool_calls) ? row.tool_calls : [];
    for (const rawCall of toolCalls) {
      const call = asRecord(rawCall);
      const fn = asRecord(call.function);
      const name = String(fn.name ?? '');
      if (!name) {
        dropped.push('gemini:functionCall without name');
        continue;
      }
      const callId = typeof call.id === 'string' ? call.id : '';
      if (callId && name) {
        pendingResults.set(callId, name);
        callNames.set(callId, name);
      }
      let args: unknown = {};
      if (typeof fn.arguments === 'string') {
        try {
          args = fn.arguments ? JSON.parse(fn.arguments) : {};
        } catch {
          dropped.push(`gemini:functionCall ${name}: invalid JSON arguments`);
        }
      } else if (fn.arguments !== undefined) {
        args = fn.arguments;
      }
      parts.push({ functionCall: { name, args } });
    }
    push(role, parts);
  }
  return { contents, systemParts };
}

function encodeGeminiRequest(ir: CanonicalRequest, dropped: string[]): Record<string, unknown> {
  const { contents, systemParts } = geminiContents(ir, dropped);
  if (!contents.length) dropped.push('gemini:no message content in IR');
  const out: Record<string, unknown> = { contents };
  if (systemParts.length) out.systemInstruction = { parts: systemParts };
  const generationConfig: Record<string, unknown> = {};
  if (ir.maxTokens !== undefined) generationConfig.maxOutputTokens = ir.maxTokens;
  if (ir.temperature !== undefined) generationConfig.temperature = ir.temperature;
  if (ir.topP !== undefined) generationConfig.topP = ir.topP;
  if (ir.topK !== undefined) generationConfig.topK = ir.topK;
  if (ir.stop?.length) generationConfig.stopSequences = ir.stop;
  if (ir.seed !== undefined) generationConfig.seed = ir.seed;
  if (ir.presencePenalty !== undefined) generationConfig.presencePenalty = ir.presencePenalty;
  if (ir.frequencyPenalty !== undefined) generationConfig.frequencyPenalty = ir.frequencyPenalty;
  if (ir.candidateCount !== undefined) generationConfig.candidateCount = ir.candidateCount;
  if (ir.responseFormat !== undefined) {
    const format = asRecord(ir.responseFormat);
    if (format.type === 'json_object') {
      generationConfig.responseMimeType = 'application/json';
    } else if (format.type === 'json_schema') {
      generationConfig.responseMimeType = 'application/json';
      const schema = asRecord(format.json_schema).schema;
      if (schema && typeof schema === 'object') generationConfig.responseSchema = schema;
      else dropped.push('response_format:json_schema without schema');
    } else if (format.type !== 'text') {
      dropped.push(`response_format:${String(format.type)}`);
    }
  }
  if (Object.keys(generationConfig).length) out.generationConfig = generationConfig;
  if (ir.tools?.length) {
    const declarations: unknown[] = [];
    for (const raw of ir.tools) {
      const tool = asRecord(raw);
      const fn = asRecord(tool.function);
      if (tool.type !== undefined && tool.type !== 'function') {
        dropped.push(`tool:${String(fn.name ?? tool.type)} (server tool)`);
        continue;
      }
      if (fn.name === undefined) {
        dropped.push('tool:function without name');
        continue;
      }
      const decl: Record<string, unknown> = { name: fn.name };
      if (fn.description !== undefined) decl.description = fn.description;
      if (fn.parameters !== undefined) decl.parameters = fn.parameters;
      declarations.push(decl);
    }
    if (declarations.length) out.tools = [{ functionDeclarations: declarations }];
  }
  if (ir.toolChoice !== undefined && ir.toolChoice !== 'auto') {
    const choice = ir.toolChoice;
    if (choice === 'required') {
      out.toolConfig = { functionCallingConfig: { mode: 'ANY' } };
    } else if (choice === 'none') {
      out.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
    } else if (typeof choice === 'object') {
      const named = asRecord(asRecord(choice).function).name;
      if (typeof named === 'string' && named) {
        out.toolConfig = { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [named] } };
      } else {
        dropped.push('gemini:tool_choice:object');
      }
    } else {
      dropped.push(`gemini:tool_choice:${String(choice)}`);
    }
  }
  return out;
}

/** Encode the canonical request IR into an upstream format's wire body. */
export function encodeRequest(format: FormatType, ir: CanonicalRequest): RequestTranslation {
  const dropped = [...ir.dropped];
  let body: Record<string, unknown>;
  switch (format) {
    case 'openai':
      body = encodeOpenaiRequest(ir, dropped);
      break;
    case 'anthropic': {
      body = encodeAnthropicRequest(ir, dropped);
      break;
    }
    case 'gemini':
      body = encodeGeminiRequest(ir, dropped);
      break;
    default: {
      const exhaustive: never = format;
      return exhaustive;
    }
  }
  return { body, dropped };
}
