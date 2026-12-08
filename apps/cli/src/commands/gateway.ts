import { createGatewayHandler } from '@ocproxy/proxy';
import { fail } from '../output';
import { serviceStatus, startService, stopService } from '../services';
import type { CliContext } from '../types';

export async function gatewayServeCommand(ctx: CliContext): Promise<void> {
  const port = Number(ctx.flags.port ?? 7412);
  const host = String(ctx.flags.host ?? '127.0.0.1');
  const handler = createGatewayHandler({
    runtime: ctx.runtime,
    configPath: ctx.configFile,
    nodesPath: ctx.runtime.path.join(ctx.paths.data, 'nodes.json'),
  });
  const handle = ctx.runtime.server.serve({ port, host, fetch: handler });
  process.stdout.write(`[ocproxy] gateway listening on http://${host}:${port}\n`);
  const shutdown = () => {
    Promise.resolve(handle.stop()).finally(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

export async function gatewayCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'start';
  if (sub === 'start') {
    await startService(ctx, 'gateway', {
      entryArgs: ['__gateway-serve'],
      preferredPort: Number(ctx.flags.port ?? 7412),
      host: String(ctx.flags.host ?? '127.0.0.1'),
      foreground: Boolean(ctx.flags.fg ?? ctx.flags.foreground),
      foregroundRun: () => gatewayServeCommand(ctx),
    });
    return;
  }
  if (sub === 'status') return serviceStatus(ctx, 'gateway');
  if (sub === 'stop') return stopService(ctx, 'gateway');
  fail(`gateway ${sub}: unknown subcommand`, ctx.opts);
}
