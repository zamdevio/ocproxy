import { VERSION } from '@ocproxy/core';
import { print } from '../output';
import type { CliContext } from '../types';

export async function versionCommand(ctx: CliContext): Promise<void> {
  print(ctx.opts.json ? { name: 'ocproxy', version: VERSION } : `ocproxy ${VERSION}`, ctx.opts);
}
