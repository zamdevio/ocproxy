import type { FormatType } from '@ocproxy/core';

export interface NormalizedChatBody {
  body: Record<string, unknown>;
  changes: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isKeepablePart(part: unknown): boolean {
  if (part == null) return false;
  if (!isRecord(part)) return true;
  if (!('text' in part)) return true;
  if (part.text !== '' && part.text != null) return true;
  return !Object.keys(part).every((key) => key === 'text' || key === 'thought' || key === 'thoughtSignature');
}

/**
 * OpenAI chat messages: strict providers reject empty strings, empty content
 * arrays, and null content on non-assistant roles. Assistant tool-call turns
 * with no text use `null` (not `[]` or `""`).
 */
export function normalizeOpenaiMessages(messages: unknown[]): { messages: unknown[]; changes: string[] } {
  const changes: string[] = [];
  if (!Array.isArray(messages)) return { messages, changes };
  const out = messages.map((raw, i) => {
    if (!raw || typeof raw !== 'object') return raw;
    const m = raw as { role?: string; content?: unknown };
    const role = m.role;
    let content = m.content;
    let changed = false;
    if (content === '' || (content == null && role !== 'assistant')) {
      content = role === 'assistant' ? null : ' ';
      changed = true;
      changes.push(`messages[${i}] (${role}): normalized empty content`);
    } else if (Array.isArray(content)) {
      const parts = content.filter((p) => {
        if (p == null) return false;
        if (typeof p === 'object' && (p as { type?: string; text?: string }).type === 'text') {
          const text = (p as { text?: string }).text;
          if (text === '' || text == null) return false;
        }
        return true;
      });
      if (parts.length === 0) {
        content = role === 'assistant' ? null : ' ';
        changed = true;
        changes.push(`messages[${i}] (${role}): empty content array normalized`);
      } else if (parts.length !== content.length) {
        content = parts;
        changed = true;
        changes.push(`messages[${i}] (${role}): removed empty text parts`);
      }
    }
    return changed ? { ...m, content } : raw;
  });
  return { messages: out, changes };
}

/**
 * Anthropic messages: content must be a non-empty string or non-empty block
 * array. Empty assistant turns are dropped; empty user turns become a single
 * space so the turn boundary survives without an invalid empty content.
 */
export function normalizeAnthropicMessages(messages: unknown[]): { messages: unknown[]; changes: string[] } {
  const changes: string[] = [];
  const out: unknown[] = [];
  for (let i = 0; i < messages.length; i++) {
    const raw = messages[i];
    if (!isRecord(raw)) {
      out.push(raw);
      continue;
    }
    const role = typeof raw.role === 'string' ? raw.role : '';
    const where = `messages[${i}] (${role})`;
    let content = raw.content;
    let changed = false;
    if (typeof content === 'string') {
      if (content === '') {
        if (role === 'assistant') {
          changes.push(`${where}: dropped empty assistant message`);
          continue;
        }
        content = ' ';
        changed = true;
        changes.push(`${where}: normalized empty content`);
      }
    } else if (Array.isArray(content)) {
      const parts = content.filter((p) => {
        if (p == null) return false;
        if (isRecord(p) && p.type === 'text') {
          return typeof p.text === 'string' && p.text !== '';
        }
        return true;
      });
      if (parts.length === 0) {
        if (role === 'assistant') {
          changes.push(`${where}: dropped empty assistant message`);
          continue;
        }
        content = ' ';
        changed = true;
        changes.push(`${where}: empty content array normalized`);
      } else if (parts.length !== content.length) {
        content = parts;
        changed = true;
        changes.push(`${where}: removed empty content parts`);
      }
    } else if (content == null) {
      if (role === 'assistant') {
        changes.push(`${where}: dropped empty assistant message`);
        continue;
      }
      content = ' ';
      changed = true;
      changes.push(`${where}: normalized missing content`);
    }
    out.push(changed ? { ...raw, content } : raw);
  }
  return { messages: out, changes };
}

/** Gemini contents: drop empty text parts and content turns whose parts become empty. */
export function normalizeGeminiContents(contents: unknown[]): { contents: unknown[]; changes: string[] } {
  const changes: string[] = [];
  const out: unknown[] = [];
  for (let i = 0; i < contents.length; i++) {
    const raw = contents[i];
    if (!isRecord(raw) || !Array.isArray(raw.parts)) {
      out.push(raw);
      continue;
    }
    const parts = raw.parts.filter(isKeepablePart);
    if (parts.length === 0) {
      changes.push(`contents[${i}]: dropped empty content turn`);
      continue;
    }
    if (parts.length !== raw.parts.length) {
      changes.push(`contents[${i}]: removed empty text parts`);
      out.push({ ...raw, parts });
    } else {
      out.push(raw);
    }
  }
  return { contents: out, changes };
}

function normalizeSystemBlocks(system: unknown[]): unknown[] {
  return system.filter((block) => {
    if (block == null) return false;
    if (isRecord(block) && block.type === 'text') {
      return typeof block.text === 'string' && block.text !== '';
    }
    return true;
  });
}

/** Normalize a chat request body for the wire format that will carry it. */
export function normalizeChatRequest(format: FormatType, body: Record<string, unknown>): NormalizedChatBody {
  const changes: string[] = [];
  let next = body;
  if (format === 'openai' || format === 'anthropic') {
    if (Array.isArray(body.messages)) {
      const result =
        format === 'openai' ? normalizeOpenaiMessages(body.messages) : normalizeAnthropicMessages(body.messages);
      if (result.changes.length > 0) {
        next = { ...next, messages: result.messages };
        changes.push(...result.changes);
      }
    }
    if (format === 'anthropic' && Array.isArray(body.system)) {
      const system = normalizeSystemBlocks(body.system);
      if (system.length !== body.system.length) {
        if (system.length === 0) {
          const { system: _drop, ...rest } = next;
          next = rest;
        } else {
          next = { ...next, system };
        }
        changes.push('system: removed empty text blocks');
      }
    }
    return { body: next, changes };
  }
  if (Array.isArray(body.contents)) {
    const result = normalizeGeminiContents(body.contents);
    if (result.changes.length > 0) {
      next = { ...next, contents: result.contents };
      changes.push(...result.changes);
    }
  }
  if (isRecord(body.systemInstruction) && Array.isArray(body.systemInstruction.parts)) {
    const instruction = body.systemInstruction as Record<string, unknown>;
    const originalParts = instruction.parts as unknown[];
    const parts = originalParts.filter(isKeepablePart);
    if (parts.length === 0) {
      const { systemInstruction: _drop, ...rest } = next;
      next = rest;
      changes.push('systemInstruction: dropped empty blocks');
    } else if (parts.length !== originalParts.length) {
      next = { ...next, systemInstruction: { ...instruction, parts } };
      changes.push('systemInstruction: removed empty text parts');
    }
  }
  return { body: next, changes };
}
