import { loadConfig } from '@ocproxy/core';
import { startServer } from '@ocproxy/proxy';
import { serviceStatus, startService, stopService } from '../services';
import type { CliContext } from '../types';

function forward(ctx: CliContext): ReturnType<typeof startServer> {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  const port = Number(ctx.flags.port ?? cfg.port);
  const host = String(ctx.flags.host ?? cfg.host);
  return startServer({ port, host, configPath: ctx.configFile, runtime: ctx.runtime });
}

export async function startCommand(ctx: CliContext): Promise<void> {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  await startService(ctx, 'proxy', {
    entryArgs: ['__serve', '--config', ctx.configFile],
    preferredPort: Number(ctx.flags.port ?? cfg.port),
    host: String(ctx.flags.host ?? cfg.host),
    foreground: Boolean(ctx.flags.fg ?? ctx.flags.foreground),
    foregroundRun: () => {
      forward(ctx);
    },
    configFile: ctx.configFile,
  });
}

export async function serveCommand(ctx: CliContext): Promise<void> {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  const port = Number(ctx.flags.port ?? cfg.port);
  const host = String(ctx.flags.host ?? cfg.host);
  process.stdout.write(`[ocproxy] proxy listening on http://${host}:${port} (pid ${ctx.runtime.system.pid})\n`);
  const handle = forward(ctx);
  const shutdown = () => {
    Promise.resolve(handle.stop()).finally(() => process.exit(0));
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
