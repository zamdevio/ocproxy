import { print } from '../output';
import type { CliContext } from '../types';

export async function versionCommand(ctx: CliContext): Promise<void> {
  print(ctx.opts.json ? { name: 'ocproxy', version: '0.1.0' } : 'ocproxy 0.1.0', ctx.opts);
}
