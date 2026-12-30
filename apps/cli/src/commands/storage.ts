import { controlOrFail } from '../control';
import { clearStorage, storageStatus, sweepStorageOrphans } from '../control/storage';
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
        ['database', bytes(status.database)],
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
  if (sub === 'clear') {
    const result = await controlOrFail(ctx, () =>
      clearStorage(ctx, {
        store: args[1] ?? ctx.flags.store,
        olderThan: ctx.flags['older-than'],
        all: ctx.flags.all === true,
      }),
    );
    show(
      'storage clear',
      [
        ['store', result.store],
        ['removed', String(result.removed)],
      ],
      ctx.opts,
      result,
    );
    return;
  }
  fail('usage: ocproxy storage status|sweep|clear', ctx.opts);
}
