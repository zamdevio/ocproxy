import { fail, ok } from '../output';
import { type ServiceName, logsService } from '../services';
import type { CliContext } from '../types';

export async function logsCommand(ctx: CliContext, args: string[]): Promise<void> {
  if (args[0] === 'delete' || ctx.flags.clear) {
    for (const name of ['proxy', 'ui'] as ServiceName[]) {
      const file = ctx.runtime.path.join(ctx.paths.logs, `${name}.log`);
      if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.deleteFile(file);
    }
    ok('logs cleared', ctx.opts);
    return;
  }
  const name = (args[0] ?? 'proxy') as ServiceName;
  if (name !== 'proxy' && name !== 'ui') fail(`unknown service '${name}'`, ctx.opts);
  await logsService(ctx, name, {
    follow: Boolean(ctx.flags.follow ?? ctx.flags.f),
    lines: Number(ctx.flags.lines ?? ctx.flags.n ?? 50),
  });
}
