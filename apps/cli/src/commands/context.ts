import { controlOrFail } from '../control';
import {
  type ContextPatch,
  type ContextView,
  type TokenContextPatch,
  type TokenContextView,
  getContext,
  getTokenContext,
  resetContext,
  resetTokenContext,
  setContext,
  setTokenContext,
} from '../control/context';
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
    ['max tokens', view.max_tokens?.toString() ?? '(from provider window)'],
    ['reserve output', String(view.reserve_output)],
    ['safety margin', String(view.safety_margin)],
    ['keep turns', String(view.keep_turns)],
    ['keep tail', String(view.keep_tail)],
  ];
}

function tokenRows(view: TokenContextView): Array<[string, string]> {
  const override = view.override as Record<string, unknown>;
  const mark = (key: string, value: string) => (key in override ? `${value} (token)` : value);
  return [
    ['token', view.token],
    ['enabled', mark('enabled', view.effective.enabled ? 'yes' : 'no')],
    ['strategy', mark('strategy', view.effective.strategy)],
    ['max tokens', mark('max_tokens', view.effective.max_tokens?.toString() ?? '(from provider window)')],
    ['reserve output', mark('reserve_output', String(view.effective.reserve_output))],
    ['safety margin', mark('safety_margin', String(view.effective.safety_margin))],
    ['keep turns', mark('keep_turns', String(view.effective.keep_turns))],
    ['keep tail', mark('keep_tail', String(view.effective.keep_tail))],
  ];
}

/** With `forToken`, `inherit` on a field drops the token's own value. */
function patchFromFlags(ctx: CliContext, forToken = false): TokenContextPatch {
  if (ctx.flags.on && ctx.flags.off) fail('pass --on or --off, not both', ctx.opts);
  const patch: TokenContextPatch = {};
  if (ctx.flags.on) patch.enabled = true;
  if (ctx.flags.off) patch.enabled = false;
  for (const [flag, key] of SET_FLAGS) {
    const value = ctx.flags[flag];
    if (value === undefined) continue;
    if (forToken && value === 'inherit') (patch as Record<string, null>)[key] = null;
    else if (key === 'max_tokens' && (value === 'auto' || value === 'upstream' || value === 'provider'))
      patch.max_tokens = null;
    else (patch as Record<string, unknown>)[key] = key === 'strategy' ? String(value) : value;
  }
  return patch;
}

/** `context show|set|reset --token NAME`: one token's override on top of the global settings. */
async function tokenContext(ctx: CliContext, sub: string, token: string): Promise<void> {
  if (sub === 'show') {
    const view = await controlOrFail(ctx, () => getTokenContext(ctx, token));
    show('context show', tokenRows(view), ctx.opts, view);
    return;
  }
  if (sub === 'reset') {
    const view = await controlOrFail(ctx, () => resetTokenContext(ctx, token, 'cli'));
    show('context reset', [...tokenRows(view), ['override', 'removed']], ctx.opts, { ...view, reset: true });
    return;
  }
  if (sub === 'set') {
    const patch = patchFromFlags(ctx, true);
    const view = await controlOrFail(ctx, () => setTokenContext(ctx, token, patch, 'cli'));
    show('context set', tokenRows(view), ctx.opts, view);
    return;
  }
  fail(`context ${sub}: unknown subcommand`, ctx.opts);
}

export async function contextCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'show';
  if (ctx.flags.token !== undefined) {
    if (typeof ctx.flags.token !== 'string') fail('usage: --token NAME', ctx.opts);
    await tokenContext(ctx, sub, ctx.flags.token);
    return;
  }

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
    const view = resetContext(ctx, 'cli');
    show('context reset', [...rows(view), ['settings', 'restored defaults']], ctx.opts, { ...view, reset: true });
    return;
  }

  if (sub === 'set') {
    const patch = patchFromFlags(ctx) as ContextPatch;
    const changed = ['on', 'off', ...SET_FLAGS.map(([flag]) => flag)].filter((flag) => ctx.flags[flag] !== undefined);
    const view = await controlOrFail(ctx, () => setContext(ctx, patch, 'cli'));
    show('context set', [['changed', changed.join(', ') || '-'], ...rows(view)], ctx.opts, {
      changed,
      context: view,
    });
    return;
  }

  fail(`context ${sub}: unknown subcommand`, ctx.opts);
}
