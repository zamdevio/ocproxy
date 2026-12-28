import { getFailover, setFailover } from '../failover-control';
import { ControlError, controlOrFail } from '../control';
import { fail, show } from '../output';
import type { CliContext } from '../types';

/** Failover config lives in `config.json` under `failover`. */
export async function failoverCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'show';
  if (sub === 'show') {
    const current = getFailover(ctx);
    show(
      'failover',
      [
        ['enabled', current.enabled ? 'yes' : 'no'],
        ['max_retries', String(current.max_retries)],
      ],
      ctx.opts,
      current,
    );
    return;
  }
  if (sub === 'set') {
    const enabled = ctx.flags.enabled;
    const retries = ctx.flags['max-retries'];
    const patch: { enabled?: boolean; max_retries?: number } = {};
    if (enabled !== undefined) {
      if (enabled !== true && enabled !== 'true' && enabled !== false && enabled !== 'false') {
        throw new ControlError('--enabled must be true or false');
      }
      patch.enabled = enabled === true || enabled === 'true';
    }
    if (retries !== undefined) patch.max_retries = Number(retries);
    const current = await controlOrFail(ctx, () => setFailover(ctx, patch));
    show(
      'failover set',
      [
        ['enabled', current.enabled ? 'yes' : 'no'],
        ['max_retries', String(current.max_retries)],
      ],
      ctx.opts,
      current,
    );
    return;
  }
  fail(`failover ${sub}: unknown subcommand (show, set)`, ctx.opts);
}
