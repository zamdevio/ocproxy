import { type RuleConfig, appendAudit, createConfigStore } from '@ocproxy/core';
import { ControlError } from './control';
import type { CliContext } from './types';

/**
 * Ordered policy rules (`config.rules`, first match wins), shared by
 * `ocproxy policy rule` and the dashboard API. Nothing here prints or exits.
 */

export const RULE_ACTIONS = ['allow', 'deny', 'limit'] as const;

type Actor = 'cli' | 'dashboard';

/**
 * Rule fields to set. `token` / `model` take a glob; `*`, blank, or null match
 * everything. `rpm` / `max_output_tokens` apply to limit rules; null clears.
 */
export interface RulePatch {
  id?: string;
  action?: string;
  token?: string | null;
  model?: string | null;
  rpm?: number | null;
  max_output_tokens?: number | null;
}

function store(ctx: CliContext) {
  return createConfigStore(ctx.configFile, ctx.runtime);
}

function checkId(id: string): void {
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new ControlError('rule id: letters, digits, dot, dash, or underscore only');
}

function glob(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed !== '*' ? trimmed : undefined;
}

function limitValue(label: string, value: number | null | undefined): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Number.isInteger(value) || value <= 0) throw new ControlError(`${label} must be a whole number above 0`);
  return value;
}

/** Applies a patch to a copy of `rule` and checks the result as a whole. */
function patched(rule: RuleConfig, patch: RulePatch): RuleConfig {
  const next: RuleConfig = { ...rule, match: { ...rule.match }, ...(rule.limit ? { limit: { ...rule.limit } } : {}) };
  if (patch.action !== undefined) {
    if (!(RULE_ACTIONS as readonly string[]).includes(patch.action)) {
      throw new ControlError(`action must be one of: ${RULE_ACTIONS.join(', ')}`);
    }
    next.action = patch.action as RuleConfig['action'];
  }
  if (patch.token !== undefined) next.match.client = glob(patch.token);
  if (patch.model !== undefined) next.match.model = glob(patch.model);
  if (next.match.client === undefined) Reflect.deleteProperty(next.match, 'client');
  if (next.match.model === undefined) Reflect.deleteProperty(next.match, 'model');
  const limit = { ...next.limit };
  if (patch.rpm !== undefined) limit.rpm = limitValue('rpm', patch.rpm);
  if (patch.max_output_tokens !== undefined) {
    limit.max_output_tokens = limitValue('max output tokens', patch.max_output_tokens);
  }
  if (next.action === 'limit') {
    if (!limit.rpm && !limit.max_output_tokens)
      throw new ControlError('a limit rule needs rpm and/or max output tokens');
    next.limit = {
      ...(limit.rpm ? { rpm: limit.rpm } : {}),
      ...(limit.max_output_tokens ? { max_output_tokens: limit.max_output_tokens } : {}),
    };
  } else {
    Reflect.deleteProperty(next, 'limit');
  }
  return next;
}

/** One line for the audit log and CLI output. */
export function describeRule(rule: RuleConfig): string {
  const parts = [rule.action, `token=${rule.match.client ?? '*'}`, `model=${rule.match.model ?? '*'}`];
  if (rule.limit?.rpm) parts.push(`rpm=${rule.limit.rpm}`);
  if (rule.limit?.max_output_tokens) parts.push(`max_output=${rule.limit.max_output_tokens}`);
  return parts.join(' ');
}

export function listRules(ctx: CliContext): RuleConfig[] {
  return store(ctx).read().rules;
}

function find(rules: RuleConfig[], id: string): number {
  const index = rules.findIndex((rule) => rule.id === id);
  if (index < 0) throw new ControlError(`rule '${id}' not found`);
  return index;
}

export function addRule(ctx: CliContext, patch: RulePatch, actor: Actor): { rule: RuleConfig; position: number } {
  const id = patch.id?.trim() || `rule_${ctx.runtime.crypto.randomToken(4)}`;
  checkId(id);
  const rule = patched({ id, match: {}, action: 'deny' }, { action: 'deny', ...patch, id });
  let position = -1;
  store(ctx).update((draft) => {
    if (draft.rules.some((existing) => existing.id === id)) throw new ControlError(`rule '${id}' already exists`);
    draft.rules.push(rule);
    position = draft.rules.length - 1;
  });
  appendAudit(ctx.runtime, { actor, event: 'rule.created', name: id, detail: describeRule(rule) });
  return { rule, position };
}

export function updateRule(
  ctx: CliContext,
  id: string,
  patch: RulePatch,
  actor: Actor,
): { before: RuleConfig; after: RuleConfig } {
  const fields = Object.entries(patch).filter(([key, value]) => key !== 'id' && value !== undefined);
  const rename = patch.id?.trim();
  if (!fields.length && (!rename || rename === id)) throw new ControlError('nothing to update');
  if (rename) checkId(rename);
  let before: RuleConfig | null = null;
  let after: RuleConfig | null = null;
  store(ctx).update((draft) => {
    const index = find(draft.rules, id);
    before = draft.rules[index] as RuleConfig;
    if (rename && rename !== id && draft.rules.some((rule) => rule.id === rename)) {
      throw new ControlError(`rule '${rename}' already exists`);
    }
    after = { ...patched(before, patch), id: rename || id };
    draft.rules[index] = after;
  });
  if (!before || !after) throw new ControlError(`rule '${id}' not found`);
  const done = after as RuleConfig;
  const detail = `${describeRule(done)}${done.id !== id ? ` (was ${id})` : ''}`;
  appendAudit(ctx.runtime, { actor, event: 'rule.updated', name: done.id, detail });
  return { before, after: done };
}

/** Moves a rule to `to` (0 = evaluated first); returns its new position. */
export function moveRule(ctx: CliContext, id: string, to: number, actor: Actor): { from: number; to: number } {
  if (!Number.isInteger(to) || to < 0) throw new ControlError('position must be a whole number (0 = first)');
  let from = -1;
  let placed = -1;
  store(ctx).update((draft) => {
    from = find(draft.rules, id);
    const [rule] = draft.rules.splice(from, 1);
    placed = Math.min(to, draft.rules.length);
    draft.rules.splice(placed, 0, rule as RuleConfig);
  });
  appendAudit(ctx.runtime, { actor, event: 'rule.moved', name: id, detail: `${from} -> ${placed}` });
  return { from, to: placed };
}

export function removeRule(ctx: CliContext, id: string, actor: Actor): { remaining: number } {
  let remaining = 0;
  store(ctx).update((draft) => {
    find(draft.rules, id);
    draft.rules = draft.rules.filter((rule) => rule.id !== id);
    remaining = draft.rules.length;
  });
  appendAudit(ctx.runtime, { actor, event: 'rule.removed', name: id });
  return { remaining };
}
