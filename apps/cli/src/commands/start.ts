import { loadConfig } from '@ocproxy/core';
import { listen } from '../server';
import { serviceStatus, startService, stopService } from '../services';
import type { CliContext } from '../types';

/**
 * `ocproxy start` runs the unified server: the dashboard (paired via `pair`)
 * and the provider data plane share one port. `pair start` is the same server
 * plus a fresh pairing link.
 */
export async function startCommand(ctx: CliContext): Promise<void> {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  await startService(ctx, 'proxy', {
    entryArgs: ['__serve'],
    preferredPort: Number(ctx.flags.port ?? cfg.port),
    host: String(ctx.flags.host ?? cfg.host),
    foreground: Boolean(ctx.flags.fg ?? ctx.flags.foreground),
    foregroundRun: () => serveCommand(ctx),
    configFile: ctx.configFile,
  });
}

export async function serveCommand(ctx: CliContext): Promise<void> {
  const server = listen(ctx);
  process.stdout.write(
    `[ocproxy] listening on http://${server.host}:${server.port} — dashboard at /, data plane at /openai/v1 (pid ${ctx.runtime.system.pid})\n`,
  );
  const shutdown = () => {
    Promise.resolve(server.stop()).finally(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

export async function stopCommand(ctx: CliContext): Promise<void> {
  await stopService(ctx, 'proxy');
}

export async function restartCommand(ctx: CliContext): Promise<void> {
  await stopService(ctx, 'proxy');
  await startCommand(ctx);
}

export async function statusCommand(ctx: CliContext): Promise<void> {
  await serviceStatus(ctx, 'proxy');
}
