import { VERSION } from '@ocproxy/core';
import { print } from '../output';
import type { CliContext } from '../types';

export async function versionCommand(ctx: CliContext): Promise<void> {
  print(`ocproxy ${VERSION}`, { ...ctx.opts, json: false });
}
