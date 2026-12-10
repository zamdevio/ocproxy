import { HARNESS_RAW } from './harness';
import { FREE_TEMPLATE } from './template';

/**
 * Free-lane body shaping, ported from the legacy working impostor
 * (maintainer/temp/legacy/opencode-free/src/server.ts): harness system prompt
 * first, tool roster merged into the CLI template, forced streaming with
 * usage in the stream. The upstream gate rejects requests that do not look
 * like the official CLI's agent-shaped request (measured, queue S1).
 */

const MODEL_BLOCK = /# Your Model\n- Name: .*\n- Provider ID: .*\n- Model ID: .*/;

/** Re-point the harness' model block at the requested model. */
export function harnessFor(model: string, name?: string): string {
  const block = `# Your Model\n- Name: ${name || model}\n- Provider ID: opencode\n- Model ID: ${model}`;
  return MODEL_BLOCK.test(HARNESS_RAW) ? HARNESS_RAW.replace(MODEL_BLOCK, block) : `${HARNESS_RAW}\n${block}`;
}

/**
 * Tool results must reach the gate as a plain string: the upstream converts
 * them to Responses-API `function_call_output` items whose `output` only
 * accepts string|array. Clients like the mobile app wrap results in an
 * envelope ({ output, status: { failed } }) — flatten that or the whole
 * conversation is rejected with `input/<n>/output` validation errors.
 */
function flattenToolContent(content: unknown): unknown {
  if (typeof content === 'string') {
    try {
      const parsed = JSON.parse(content) as unknown;
      if (
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        'output' in (parsed as Record<string, unknown>)
      ) {
        return flattenToolContent((parsed as Record<string, unknown>).output);
      }
    } catch {
      /* plain string result */
    }
    return content;
  }
  if (content === undefined || content === null) return '';
  if (typeof content === 'object' && !Array.isArray(content) && 'output' in (content as Record<string, unknown>)) {
    return flattenToolContent((content as Record<string, unknown>).output);
  }
  if (typeof content === 'object') return JSON.stringify(content);
  return content;
}

export function sanitizeMessages(input: unknown[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const m of input) {
    if (!m || typeof m !== 'object' || typeof (m as Record<string, unknown>).role !== 'string') continue;
    const src = m as Record<string, unknown>;
    const role = src.role === 'developer' ? 'system' : (src.role as string);
    const msg: Record<string, unknown> = { role };
    for (const key of ['content', 'name', 'tool_call_id', 'tool_calls']) {
      if (src[key] !== undefined) msg[key] = src[key];
    }
    if (role === 'tool') {
      // The gate converts tool turns to Responses `function_call_output`
      // items and reads `output` (string|array) — the CLI's own shape.
      // `content` stays in sync so both conventions are satisfied.
      const flattened = flattenToolContent(msg.content);
      msg.content = flattened;
      msg.output = flattened;
    }
    out.push(msg);
  }
  return out;
}

export type ToolsMode = 'merge' | 'template' | 'client';

/**
 * `merge`: template roster first, unknown client tools appended.
 * `template`: exact CLI roster. `client`: caller's roster only.
 * Returns whether the merged roster differs from the template (for fallback).
 */
export function buildTools(incoming: unknown, mode: ToolsMode): { tools: unknown[]; merged: boolean } {
  const template = FREE_TEMPLATE.tools as unknown[];
  if (mode === 'template' || !Array.isArray(incoming) || incoming.length === 0)
    return { tools: [...template], merged: false };
  if (mode === 'client') return { tools: [...incoming], merged: true };
  const base = [...template];
  const names = new Set(base.map((t) => (t as { function?: { name?: string } })?.function?.name));
  let added = false;
  for (const t of incoming) {
    const n = (t as { function?: { name?: string } })?.function?.name;
    if (n && !names.has(n)) {
      base.push(t);
      names.add(n);
      added = true;
    }
  }
  return { tools: base, merged: added };
}

export interface FreeBody {
  model: string;
  messages: Record<string, unknown>[];
  tools: unknown[];
  stream: boolean;
  stream_options: { include_usage: boolean };
  max_completion_tokens: number;
}

/**
 * Build the exact CLI-shaped body from the caller's request. Client system
 * messages follow the harness; everything else keeps its order.
 */
export function buildFreeBody(
  model: string,
  incoming: Record<string, unknown>[],
  clientTools: unknown,
  maxTokens: number | undefined,
  mode: ToolsMode,
  maxOutputDefault = FREE_TEMPLATE.max_completion_tokens as number,
): { body: FreeBody; merged: boolean } {
  const sys = incoming.filter((m) => (m as { role?: string }).role === 'system');
  const rest = incoming.filter((m) => (m as { role?: string }).role !== 'system');
  const { tools, merged } = buildTools(clientTools, mode);
  return {
    body: {
      model,
      stream: true,
      stream_options: { include_usage: true },
      max_completion_tokens: maxTokens ?? maxOutputDefault,
      tools,
      messages: [{ role: 'system', content: harnessFor(model) }, ...sys, ...rest],
    },
    merged,
  };
}
