import { type Config, ContextSchema, createConfigStore } from '@ocproxy/core';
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

export function setContext(ctx: CliContext, patch: ContextPatch): ContextView {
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
  return contextView(next);
}

export function resetContext(ctx: CliContext): ContextView {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  return contextView(
    store.update((draft) => {
      draft.context = undefined;
    }),
  );
}
