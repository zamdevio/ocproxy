import { createConfigStore } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import { kv } from '../style';
import type { CliContext } from '../types';

export async function contextCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'show';
  const store = createConfigStore(ctx.configFile, ctx.runtime);

  if (sub === 'show') {
    const cfg = store.read().context;
    if (!cfg) {
      print('context: disabled (no settings)', ctx.opts);
      return;
    }
    print(
      kv([
        ['enabled', String(cfg.enabled)],
        ['strategy', cfg.strategy],
        ['max tokens', cfg.max_tokens?.toString() ?? '(from upstream window)'],
        ['reserve output', String(cfg.reserve_output)],
        ['safety margin', String(cfg.safety_margin)],
        ['keep turns', String(cfg.keep_turns)],
        ['keep tail', String(cfg.keep_tail)],
      ]),
      ctx.opts,
    );
    return;
  }

  if (sub === 'reset') {
    store.update((draft) => {
      draft.context = undefined;
    });
    ok('context settings reset', ctx.opts);
    return;
  }

  if (sub === 'set') {
    store.update((draft) => {
      const cfg = draft.context ?? {
        enabled: true,
        strategy: 'passthrough' as const,
        reserve_output: 1024,
        safety_margin: 256,
        keep_turns: 3,
        keep_tail: 8,
      };
      if (ctx.flags.on) cfg.enabled = true;
      if (ctx.flags.off) cfg.enabled = false;
      if (ctx.flags.strategy !== undefined) {
        const strategy = String(ctx.flags.strategy);
        if (!['passthrough', 'drop-tool-results', 'trim-oldest', 'truncate-middle'].includes(strategy)) {
          fail('--strategy must be passthrough, drop-tool-results, trim-oldest, or truncate-middle', ctx.opts);
        }
        cfg.strategy = strategy as typeof cfg.strategy;
      }
      const numeric: Array<[string, keyof typeof cfg]> = [
        ['max-tokens', 'max_tokens'],
        ['reserve-output', 'reserve_output'],
        ['safety-margin', 'safety_margin'],
        ['keep-turns', 'keep_turns'],
        ['keep-tail', 'keep_tail'],
      ];
      for (const [flag, key] of numeric) {
        if (ctx.flags[flag] !== undefined) {
          (cfg as Record<string, unknown>)[key] = Number(ctx.flags[flag]);
        }
      }
      draft.context = cfg;
    });
    ok('context settings updated', ctx.opts);
    return;
  }

  fail(`context ${sub}: unknown subcommand`, ctx.opts);
}
