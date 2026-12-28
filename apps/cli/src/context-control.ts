import { type Config, ContextSchema, appendAudit, createConfigStore } from '@ocproxy/core';
import { ControlError } from './control';
import type { CliContext } from './types';

/**
 * Context budgeting settings (`config.context`), shared by `ocproxy context`
 * and the dashboard Context page. Nothing here prints or exits.
 */

type ContextConfig = NonNullable<Config['context']>;
export type ContextStrategy = ContextConfig['strategy'];

export const CONTEXT_STRATEGIES = ContextSchema.shape.strategy.removeDefault().options;

/** Schema defaults; `max_tokens` unset means "use the upstream's context window". */
export const CONTEXT_DEFAULTS: ContextConfig = ContextSchema.parse({});

export interface ContextView extends ContextConfig {
  configured: boolean;
}

export interface ContextPatch {
  enabled?: boolean;
  strategy?: string;
  /** `null` clears it back to the upstream window. */
  max_tokens?: number | null;
  reserve_output?: number;
  safety_margin?: number;
  keep_turns?: number;
  keep_tail?: number;
}

const COUNTS = ['reserve_output', 'safety_margin', 'keep_turns', 'keep_tail'] as const;

function count(name: string, value: unknown, min: number): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min) {
    throw new ControlError(`${name} must be a whole number${min > 0 ? ` of at least ${min}` : ' (0 or more)'}`);
  }
  return n;
}

export function contextView(cfg: Config): ContextView {
  if (!cfg.context) return { ...CONTEXT_DEFAULTS, enabled: false, configured: false };
  return { ...cfg.context, configured: true };
}

export function getContext(ctx: CliContext): ContextView {
  return contextView(createConfigStore(ctx.configFile, ctx.runtime).read());
}

/** Validate a patch before anything is written. */
export function checkContextPatch(patch: ContextPatch): ContextPatch {
  const out: ContextPatch = {};
  if (patch.enabled !== undefined) {
    if (typeof patch.enabled !== 'boolean') throw new ControlError('enabled must be true or false');
    out.enabled = patch.enabled;
  }
  if (patch.strategy !== undefined) {
    if (!(CONTEXT_STRATEGIES as readonly string[]).includes(String(patch.strategy))) {
      throw new ControlError(`strategy must be ${CONTEXT_STRATEGIES.join(', ')}`);
    }
    out.strategy = String(patch.strategy);
  }
  if (patch.max_tokens !== undefined) {
    out.max_tokens = patch.max_tokens === null ? null : count('max_tokens', patch.max_tokens, 1);
  }
  for (const key of COUNTS) {
    if (patch[key] !== undefined) out[key] = count(key, patch[key], key === 'keep_tail' ? 1 : 0);
  }
  return out;
}

type Actor = 'cli' | 'dashboard';

/** `null` reads as `cleared` (global max_tokens: upstream window; token field: inherit). */
function patchDetail(patch: Record<string, unknown>, cleared: string): string {
  const parts = Object.entries(patch).map(([key, value]) => `${key}=${value ?? cleared}`);
  return parts.join(' ') || 'none';
}

export function setContext(ctx: CliContext, patch: ContextPatch, actor: Actor): ContextView {
  const checked = checkContextPatch(patch);
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const next = store.update((draft) => {
    const cfg: ContextConfig = { ...(draft.context ?? CONTEXT_DEFAULTS) };
    if (checked.enabled !== undefined) cfg.enabled = checked.enabled;
    if (checked.strategy !== undefined) cfg.strategy = checked.strategy as ContextStrategy;
    if (checked.max_tokens === null) cfg.max_tokens = undefined;
    else if (checked.max_tokens !== undefined) cfg.max_tokens = checked.max_tokens;
    for (const key of COUNTS) {
      const value = checked[key];
      if (value !== undefined) cfg[key] = value;
    }
    draft.context = cfg;
  });
  appendAudit(ctx.runtime, { actor, event: 'context.updated', detail: patchDetail({ ...checked }, 'upstream') });
  return contextView(next);
}

/** Drops the global settings; per-token overrides stay. */
export function resetContext(ctx: CliContext, actor: Actor): ContextView {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const next = store.update((draft) => {
    draft.context = undefined;
  });
  appendAudit(ctx.runtime, { actor, event: 'context.reset' });
  return contextView(next);
}

/** Per-token override (`clients.<name>.context`): only the fields set here differ from the global settings. */
export type ContextOverride = Partial<ContextConfig>;

export interface TokenContextView {
  token: string;
  override: ContextOverride;
  /** Global settings with the override applied: what requests from this token get. */
  effective: ContextConfig;
}

function tokenContextView(cfg: Config, name: string): TokenContextView {
  const client = cfg.clients[name];
  if (!client || client.node_link) throw new ControlError(`token '${name}' not found`);
  const override = (client.context ?? {}) as ContextOverride;
  const { configured: _configured, ...global } = contextView(cfg);
  return { token: name, override, effective: { ...global, ...override } };
}

/** Tokens that carry an override, in config order. */
export function listTokenContexts(ctx: CliContext): TokenContextView[] {
  const cfg = createConfigStore(ctx.configFile, ctx.runtime).read();
  return Object.entries(cfg.clients)
    .filter(([, client]) => !client.node_link && client.context && Object.keys(client.context).length)
    .map(([name]) => tokenContextView(cfg, name));
}

export function getTokenContext(ctx: CliContext, name: string): TokenContextView {
  return tokenContextView(createConfigStore(ctx.configFile, ctx.runtime).read(), name);
}

/** A token override patch: `null` on any field drops the token's own value. */
export type TokenContextPatch = { [K in keyof ContextPatch]?: ContextPatch[K] | null };

const KNOWN: string[] = ['enabled', 'strategy', 'max_tokens', ...COUNTS];

/**
 * Sets fields of one token's override. A `null` field drops the token's own
 * value, so it inherits the global one (for `max_tokens`, possibly the
 * upstream window).
 */
export function setTokenContext(
  ctx: CliContext,
  name: string,
  patch: TokenContextPatch,
  actor: Actor,
): TokenContextView {
  const inherit = Object.keys(patch).filter((key) => patch[key as keyof TokenContextPatch] === null);
  const rest = Object.fromEntries(Object.entries(patch).filter(([key]) => !inherit.includes(key))) as ContextPatch;
  const checked: TokenContextPatch = { ...checkContextPatch(rest) };
  for (const key of inherit) if (KNOWN.includes(key)) (checked as Record<string, null>)[key] = null;
  if (!Object.keys(checked).length) throw new ControlError('nothing to update');
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const next = store.update((draft) => {
    const client = draft.clients[name];
    if (!client || client.node_link) throw new ControlError(`token '${name}' not found`);
    const override: ContextOverride = { ...(client.context ?? {}) };
    for (const [key, value] of Object.entries(checked)) {
      if (value === null) Reflect.deleteProperty(override, key);
      else (override as Record<string, unknown>)[key] = value;
    }
    client.context = Object.keys(override).length ? override : undefined;
  });
  const view = tokenContextView(next, name);
  appendAudit(ctx.runtime, { actor, event: 'context.updated', name, detail: patchDetail(checked, 'inherit') });
  return view;
}

/** Drops one token's override; it follows the global settings again. */
export function resetTokenContext(ctx: CliContext, name: string, actor: Actor): TokenContextView {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const next = store.update((draft) => {
    const client = draft.clients[name];
    if (!client || client.node_link) throw new ControlError(`token '${name}' not found`);
    client.context = undefined;
  });
  appendAudit(ctx.runtime, { actor, event: 'context.reset', name });
  return tokenContextView(next, name);
}
