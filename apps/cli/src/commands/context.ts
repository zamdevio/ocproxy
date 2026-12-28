import { type ContextPatch, type ContextView, getContext, resetContext, setContext } from '../context-control';
import { controlOrFail } from '../control';
import { fail, show } from '../output';
import type { CliContext } from '../types';

const SET_FLAGS: Array<[string, keyof ContextPatch]> = [
  ['strategy', 'strategy'],
  ['max-tokens', 'max_tokens'],
  ['reserve-output', 'reserve_output'],
  ['safety-margin', 'safety_margin'],
  ['keep-turns', 'keep_turns'],
  ['keep-tail', 'keep_tail'],
];

function rows(view: ContextView): Array<[string, string]> {
  return [
    ['enabled', view.enabled ? 'yes' : 'no'],
    ['strategy', view.strategy],
    ['max tokens', view.max_tokens?.toString() ?? '(from upstream window)'],
    ['reserve output', String(view.reserve_output)],
    ['safety margin', String(view.safety_margin)],
    ['keep turns', String(view.keep_turns)],
    ['keep tail', String(view.keep_tail)],
  ];
}

export async function contextCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'show';

  if (sub === 'show') {
    const view = getContext(ctx);
    if (!view.configured) {
      show(
        'context show',
        [...rows(view), ['next', 'ocproxy context set --on']],
        ctx.opts,
        view as unknown as Record<string, unknown>,
      );
      return;
    }
    show('context show', rows(view), ctx.opts, view as unknown as Record<string, unknown>);
    return;
  }

  if (sub === 'reset') {
    const view = resetContext(ctx);
    show('context reset', [...rows(view), ['settings', 'restored defaults']], ctx.opts, { ...view, reset: true });
    return;
  }

  if (sub === 'set') {
    if (ctx.flags.on && ctx.flags.off) fail('pass --on or --off, not both', ctx.opts);
    const patch: ContextPatch = {};
    if (ctx.flags.on) patch.enabled = true;
    if (ctx.flags.off) patch.enabled = false;
    for (const [flag, key] of SET_FLAGS) {
      const value = ctx.flags[flag];
      if (value === undefined) continue;
      if (key === 'max_tokens' && (value === 'auto' || value === 'upstream')) patch.max_tokens = null;
      else (patch as Record<string, unknown>)[key] = key === 'strategy' ? String(value) : value;
    }
    const changed = ['on', 'off', ...SET_FLAGS.map(([flag]) => flag)].filter((flag) => ctx.flags[flag] !== undefined);
    const view = await controlOrFail(ctx, () => setContext(ctx, patch));
    show('context set', [['changed', changed.join(', ') || '-'], ...rows(view)], ctx.opts, {
      changed,
      context: view,
    });
    return;
  }

  fail(`context ${sub}: unknown subcommand`, ctx.opts);
}
