import type { FormatType } from '@ocproxy/core';
import { anthropicToOpenai } from './request';

export interface RequestTranslation<T = Record<string, unknown>> {
  body: T;
  dropped: string[];
}

/** Optional request context carried alongside a decoded body (URL for Gemini model recovery). */
export interface RequestDecodeOptions {
  stream?: boolean;
  url?: string;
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

/** Decode an Anthropic Messages request body into the canonical request IR. */
export function decodeAnthropicRequest(body: Record<string, unknown>, opts?: RequestDecodeOptions): CanonicalRequest {
  const { body: openai, dropped } = anthropicToOpenai(body, opts);
  const out = asRecord(openai);
  const messages = Array.isArray(out.messages) ? out.messages : [];
  const system: unknown[] = [];
  const rest: unknown[] = [];
  for (const msg of messages) {
    const row = asRecord(msg);
    if (row.role === 'system') system.push(row.content);
    else rest.push(msg);
  }
  return {
    model: out.model,
    messages: rest,
    system: system.length > 0 ? (system.length === 1 ? system[0] : system) : undefined,
    tools: Array.isArray(out.tools) ? out.tools : undefined,
    toolChoice: out.tool_choice,
    maxTokens: out.max_tokens,
    temperature: out.temperature,
    topP: out.top_p,
    stop: Array.isArray(out.stop) ? out.stop : undefined,
    stream: out.stream === true,
    reasoningEffort: out.reasoning_effort,
    parallelToolCalls: out.parallel_tool_calls,
    user: out.user,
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
  for (const key of ['logprobs', 'top_logprobs', 'seed', 'n', 'presence_penalty', 'frequency_penalty']) {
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
    dropped,
  };
}

/** Decode a Gemini generateContent request body into the canonical request IR. */
export function decodeGeminiRequest(body: Record<string, unknown>, opts?: RequestDecodeOptions): CanonicalRequest {
  const dropped: string[] = [];
  const messages: unknown[] = [];
  let system: unknown[] | undefined;
  const contents = Array.isArray(body.contents) ? body.contents : [];
  for (const raw of contents) {
    const row = asRecord(raw);
    const role: 'user' | 'assistant' | 'system' =
      row.role === 'model' ? 'assistant' : row.role === 'system' ? 'system' : 'user';
    const parts = Array.isArray(row.parts) ? row.parts : [];
    const text = textOfParts(parts);
    const toolCalls = parts
      .filter((p) => asRecord(p).functionCall !== undefined)
      .map((p) => {
        const call = asRecord(asRecord(p).functionCall);
        return {
          id: String(call.id ?? ''),
          type: 'function',
          function: { name: String(call.name ?? ''), arguments: JSON.stringify(call.args ?? {}) },
        };
      });
    const toolResults = parts
      .filter((p) => asRecord(p).functionResponse !== undefined)
      .map((p) => {
        const res = asRecord(asRecord(p).functionResponse);
        return { role: 'tool', tool_call_id: String(res.id ?? ''), content: JSON.stringify(res.response ?? '') };
      });
    messages.push(...toolResults);
    if (toolCalls.length > 0) {
      messages.push({ role: 'assistant', content: text, tool_calls: toolCalls });
    } else if (role === 'system') {
      if (!system) system = [];
      system.push(text);
    } else if (text) {
      messages.push({ role, content: text });
    }
  }
  if (body.systemInstruction !== undefined) {
    const instruction = body.systemInstruction as Record<string, unknown> | undefined;
    const parts = Array.isArray(instruction?.parts) ? instruction?.parts : [];
    const text = textOfParts(parts);
    if (text) {
      if (!system) system = [];
      system.push(text);
    }
  }
  const config = asRecord(body.generationConfig);
  if (body.tools !== undefined) {
    const tools = Array.isArray(body.tools) ? body.tools : [];
    const functions = tools
      .map((tool) => asRecord(tool).functionDeclarations)
      .flatMap((decls) => (Array.isArray(decls) ? decls : []))
      .map((decl) => {
        const fn = asRecord(decl);
        return {
          type: 'function',
          function: { name: fn.name, description: fn.description, parameters: fn.parameters },
        };
      });
    dropped.push(`gemini:tools (${functions.length} declarations not decoded)`);
  }
  // Real Gemini SDKs put the model in the URL, not the JSON body.
  let model = typeof body.model === 'string' ? body.model.split('/').at(-1) : undefined;
  if (!model && opts?.url) {
    const match = /\/models\/([^/:]+)(?::[^/?]*)?/.exec(opts.url);
    if (match?.[1]) model = decodeURIComponent(match[1]).split('/').at(-1);
  }
  return {
    model,
    messages,
    system: system?.length ? (system.length === 1 ? system[0] : system) : undefined,
    maxTokens: config.maxOutputTokens,
    temperature: config.temperature,
    topP: config.topP,
    stop: Array.isArray(config.stopSequences) ? config.stopSequences : undefined,
    stream: opts?.stream === true,
    dropped,
  };
}

function textOfParts(parts: unknown): string {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) => {
      const p = asRecord(part);
      return typeof p.text === 'string' ? p.text : '';
    })
    .join('');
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

function encodeOpenaiRequest(ir: CanonicalRequest): Record<string, unknown> {
  const out: Record<string, unknown> = { messages: [...ir.messages] };
  if (ir.model !== undefined) out.model = ir.model;
  if (ir.system !== undefined) {
    const system = Array.isArray(ir.system) ? ir.system : [ir.system];
    out.messages = [
      ...system.map((content) => ({
        role: 'system',
        content: typeof content === 'string' ? content : textOf(content),
      })),
      ...ir.messages,
    ];
  }
  if (ir.maxTokens !== undefined) out.max_tokens = ir.maxTokens;
  if (ir.temperature !== undefined) out.temperature = ir.temperature;
  if (ir.topP !== undefined) out.top_p = ir.topP;
  if (ir.stop?.length) out.stop = ir.stop.slice(0, 4);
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
    out.system = system.map((content) => ({
      type: 'text',
      text: typeof content === 'string' ? content : textOf(content),
    }));
  }
  if (ir.temperature !== undefined) out.temperature = ir.temperature;
  if (ir.topP !== undefined) out.top_p = ir.topP;
  if (ir.stop?.length) out.stop_sequences = ir.stop;
  if (ir.stream) out.stream = true;
  if (ir.tools !== undefined) {
    const tools: unknown[] = [];
    for (const raw of ir.tools) {
      const tool = asRecord(raw);
      const fn = asRecord(tool.function);
      if (tool.type !== undefined && tool.type !== 'function') {
        dropped.push(`tool:${String(fn.name ?? tool.type)} (server tool)`);
        continue;
      }
      tools.push({ name: fn.name, description: fn.description, input_schema: fn.parameters ?? { type: 'object' } });
    }
    out.tools = tools;
  }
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

/** Convert a canonical message into Gemini `contents` (system folds into user turns). */
function geminiContents(ir: CanonicalRequest): unknown[] {
  const contents: unknown[] = [];
  const push = (role: 'user' | 'model', text: string) => {
    if (text) contents.push({ role, parts: [{ text }] });
  };
  const system = ir.system !== undefined ? (Array.isArray(ir.system) ? ir.system : [ir.system]) : [];
  const systemText = system
    .map((item) => (typeof item === 'string' ? item : textOf(item)))
    .filter(Boolean)
    .join('\n');
  push('user', systemText);
  for (const raw of ir.messages) {
    const row = asRecord(raw);
    const role: 'user' | 'model' = row.role === 'assistant' ? 'model' : 'user';
    if (typeof row.content === 'string') {
      push(role, row.content);
    } else if (Array.isArray(row.content)) {
      for (const block of row.content) {
        const b = asRecord(block);
        if (b.type === 'text' || typeof b.text === 'string') push(role, String(b.text ?? ''));
      }
    }
  }
  return contents;
}

function encodeGeminiRequest(ir: CanonicalRequest, dropped: string[]): Record<string, unknown> {
  const contents = geminiContents(ir);
  if (!contents.length) dropped.push('gemini:no message content in IR');
  const out: Record<string, unknown> = { contents };
  if (ir.model !== undefined) out.model = ir.model;
  const generationConfig: Record<string, unknown> = {};
  if (ir.maxTokens !== undefined) generationConfig.maxOutputTokens = ir.maxTokens;
  if (ir.temperature !== undefined) generationConfig.temperature = ir.temperature;
  if (ir.topP !== undefined) generationConfig.topP = ir.topP;
  if (ir.stop?.length) generationConfig.stopSequences = ir.stop;
  if (Object.keys(generationConfig).length) out.generationConfig = generationConfig;
  if (ir.tools?.length) dropped.push('gemini:tools (encode not implemented)');
  return out;
}

/** Encode the canonical request IR into an upstream format's wire body. */
export function encodeRequest(format: FormatType, ir: CanonicalRequest): RequestTranslation {
  const dropped = [...ir.dropped];
  let body: Record<string, unknown>;
  switch (format) {
    case 'openai':
      body = encodeOpenaiRequest(ir);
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
