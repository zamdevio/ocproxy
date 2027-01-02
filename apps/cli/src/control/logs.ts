import { ControlError } from '.';
import { type ServiceName, logFile } from '../service/services';
import type { CliContext } from '../types';

export const LOG_NAMES: ServiceName[] = ['proxy', 'cloudflared'];

/** Delete service log files, shared by `service logs --clear` and `DELETE /api/logs`. */
export function clearLogs(ctx: CliContext, name: unknown = undefined): ServiceName[] {
  const target =
    name === undefined || name === 'all' ? LOG_NAMES : Array.isArray(name) ? name : [String(name) as ServiceName];
  for (const entry of target) {
    if (!LOG_NAMES.includes(entry)) throw new ControlError(`unknown log '${entry}'`);
  }
  for (const entry of target) {
    const file = logFile(ctx, entry);
    if (ctx.runtime.fs.statKind(file) === 'file') {
      // Truncate instead of unlinking: the running service holds an append fd,
      // and deleting would leave it writing to an unlinked inode.
      ctx.runtime.fs.writeText(file, '');
    }
  }
  return target;
}

/** Read the tail of one service log. */
export function readLogTail(ctx: CliContext, name: ServiceName, lines = 200): { name: ServiceName; lines: string[] } {
  if (!LOG_NAMES.includes(name)) throw new ControlError(`unknown log '${name}'`);
  const file = logFile(ctx, name);
  if (ctx.runtime.fs.statKind(file) !== 'file') return { name, lines: [] };
  const all = ctx.runtime.fs.readText(file).split('\n');
  return { name, lines: all.slice(-lines) };
}
