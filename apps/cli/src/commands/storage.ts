import { controlOrFail } from '../control';
import { storageStatus, sweepStorageOrphans } from '../control/storage';
import { fail, show } from '../output';
import type { CliContext } from '../types';

function bytes(value: number): string {
  return `${value} B`;
}

/** `ocproxy storage status|sweep` over the same control module as `/api/storage`. */
export async function storageCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'status';
  if (sub === 'status') {
    const status = await controlOrFail(ctx, () => storageStatus(ctx));
    show(
      'storage status',
      [
        ['config', bytes(status.config)],
        ['usage', bytes(status.usage)],
        ['inspector', bytes(status.inspector)],
        ['media', bytes(status.media)],
        ['logs', bytes(status.logs)],
        ['audit', bytes(status.audit)],
        ['total', bytes(status.total)],
      ],
      ctx.opts,
      status,
    );
    return;
  }
  if (sub === 'sweep') {
    const removed = await controlOrFail(ctx, () => sweepStorageOrphans(ctx));
    show('storage sweep', [['removed', String(removed.length)]], ctx.opts, { removed });
    return;
  }
  fail('usage: ocproxy storage status|sweep', ctx.opts);
}
