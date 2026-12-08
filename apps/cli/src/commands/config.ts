import { loadConfig } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

export async function configCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'path';
  if (sub === 'path') {
    print(ctx.configFile, ctx.opts);
    return;
  }
  if (sub === 'validate') {
    try {
      loadConfig(ctx.configFile, ctx.runtime);
      ok(`valid: ${ctx.configFile}`, ctx.opts);
    } catch (e) {
      fail(String((e as Error).message), ctx.opts);
    }
    return;
  }
  if (sub === 'list') {
    try {
      const cfg = loadConfig(ctx.configFile, ctx.runtime) as Record<string, unknown>;
      const redacted = JSON.parse(JSON.stringify(cfg)) as Record<string, unknown>;
      const clients = redacted.clients as Record<string, { token?: string }> | undefined;
      if (clients) for (const client of Object.values(clients)) if (client.token) client.token = '***';
      print(redacted, ctx.opts);
    } catch (e) {
      fail(String((e as Error).message), ctx.opts);
    }
    return;
  }
  fail(`config ${sub}: planned, not implemented yet`, ctx.opts);
}
