import { loadConfig } from '@ocproxy/core';
import { bootHint, disableAutostart, enableAutostart } from '../autostart';
import { fail, ok, print } from '../output';
import { listen } from '../server';
import {
  type ServiceName,
  isRunning,
  logFile,
  logsService,
  readService,
  serviceStatus,
  startService,
  stopService,
} from '../services';
import type { CliContext } from '../types';

/**
 * `ocproxy service`: the one background service (dashboard + data plane on a
 * single port). Cross-platform by design — no systemd, no platform-specific
 * unit files; the detached process and its pid record live in the runtime
 * dir. `pair` talks to the running service instead of restarting it.
 */

/** `service --fg`: run the server in the foreground (the service record is written so status works). */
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

export async function serviceStart(ctx: CliContext): Promise<void> {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  await startService(ctx, 'proxy', {
    entryArgs: ['__serve'],
    preferredPort: Number(ctx.flags.port ?? cfg.port ?? 7410),
    host: String(ctx.flags.host ?? cfg.host ?? '127.0.0.1'),
    exactPort: true,
    foreground: Boolean(ctx.flags.fg ?? ctx.flags.foreground),
    foregroundRun: () => serveCommand(ctx),
    configFile: ctx.configFile,
  });
}

export async function serviceStop(ctx: CliContext): Promise<void> {
  await stopService(ctx, 'proxy');
}

export async function serviceRestart(ctx: CliContext): Promise<void> {
  await stopService(ctx, 'proxy');
  await serviceStart(ctx);
}

const LOG_NAMES: ServiceName[] = ['proxy', 'cloudflared', 'gateway'];

export async function serviceLogs(ctx: CliContext, args: string[]): Promise<void> {
  if (ctx.flags.clear) {
    for (const name of LOG_NAMES) {
      const file = logFile(ctx, name);
      if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.deleteFile(file);
    }
    ok('logs cleared', ctx.opts);
    return;
  }
  const name = (args[0] ?? 'proxy') as ServiceName;
  if (!LOG_NAMES.includes(name)) fail(`unknown log '${name}' (one of: ${LOG_NAMES.join(', ')})`, ctx.opts);
  await logsService(ctx, name, {
    follow: Boolean(ctx.flags.follow ?? ctx.flags.f),
    lines: Number(ctx.flags.lines ?? ctx.flags.n ?? 50),
  });
}

export async function serviceCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'status';
  switch (sub) {
    case 'start':
      return serviceStart(ctx);
    case 'stop':
      return serviceStop(ctx);
    case 'restart':
      return serviceRestart(ctx);
    case 'status':
      return serviceStatus(ctx, 'proxy');
    case 'enable': {
      const file = await enableAutostart(ctx);
      ok(`service will start at login (${bootHint(ctx.runtime.system.platform)})`, ctx.opts);
      if (!ctx.opts.quiet && !ctx.opts.json) print(`  ${file}`, ctx.opts);
      return;
    }
    case 'disable': {
      await disableAutostart(ctx);
      ok('service will not start at login', ctx.opts);
      return;
    }
    case 'logs':
      return serviceLogs(ctx, args.slice(1));
    default:
      fail(`service ${sub}: unknown subcommand (start|stop|restart|status|logs|enable|disable)`, ctx.opts);
  }
}
