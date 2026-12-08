import { loadConfig } from '@ocproxy/core';
import { startServer } from '@ocproxy/proxy';
import { ok, verbose } from '../output';
import type { CliContext } from '../types';

export async function startCommand(ctx: CliContext): Promise<void> {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  const port = Number(ctx.flags.port ?? ctx.runtime.system.env('PORT') ?? cfg.port);
  const host = String(ctx.flags.host ?? ctx.runtime.system.env('HOST') ?? cfg.host);
  verbose(`config: ${ctx.configFile}`, ctx.opts);
  const server = startServer({ port, host, configPath: ctx.configFile, runtime: ctx.runtime });
  ok(`listening on ${server.url}`, ctx.opts);
}
