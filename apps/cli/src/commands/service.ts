import { loadConfig } from '@ocproxy/core';
import { controlOrFail } from '../control';
import { clearLogs } from '../control/logs';
import { fail, print, show } from '../output';
import { listen } from '../server';
import { bootHint, disableAutostart, enableAutostart } from '../service/autostart';
import { autostartPath } from '../service/autostart';
import {
  type ServiceName,
  logFile,
  logsService,
  readService,
  serviceStatus,
  startService,
  stopService,
} from '../service/services';
import { startTunnelSupervisor } from '../tunnel/supervisor';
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
  if (!ctx.opts.json) {
    process.stdout.write(
      `[ocproxy] listening on http://${server.host}:${server.port} — dashboard at /, data plane at /v1 (pid ${ctx.runtime.system.pid})\n`,
    );
  }
  const stopSupervisor = startTunnelSupervisor(ctx);
  const shutdown = () => {
    stopSupervisor();
    Promise.resolve(server.stop()).finally(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

export async function serviceStart(ctx: CliContext): Promise<void> {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  const host = String(ctx.flags.host ?? cfg.host ?? '127.0.0.1');
  await startService(ctx, 'proxy', {
    entryArgs: ['__serve'],
    preferredPort: Number(ctx.flags.port ?? cfg.port ?? 7410),
    host,
    bindReason: host !== (cfg.host ?? '127.0.0.1') ? 'flag' : undefined,
    exactPort: true,
    foreground: Boolean(ctx.flags.fg),
    foregroundRun: () => serveCommand(ctx),
    configFile: ctx.configFile,
  });
}

export async function serviceStop(ctx: CliContext): Promise<void> {
  await stopService(ctx, 'proxy');
}

export async function serviceRestart(ctx: CliContext): Promise<void> {
  const previous = readService(ctx, 'proxy');
  const previousPid = previous?.pid ?? null;
  const silent = ctx.opts.silent;
  ctx.opts.silent = true;
  await stopService(ctx, 'proxy');
  await serviceStart(ctx);
  ctx.opts.silent = silent;
  const next = readService(ctx, 'proxy');
  show(
    'service restart',
    [
      ['previous pid', previousPid ? String(previousPid) : '-'],
      ['pid', next ? String(next.pid) : '-'],
      ['host', next?.host ?? '-'],
      ['port', next ? String(next.port) : '-'],
      ['url', next ? `http://${next.host}:${next.port}` : '-'],
      ['log', next?.logFile ?? '-'],
    ],
    ctx.opts,
    {
      previous_pid: previousPid,
      pid: next?.pid ?? null,
      host: next?.host ?? null,
      port: next?.port ?? null,
      url: next ? `http://${next.host}:${next.port}` : null,
      log: next?.logFile ?? null,
    },
  );
}

const LOG_NAMES: ServiceName[] = ['proxy', 'cloudflared'];

export async function serviceLogs(ctx: CliContext, args: string[]): Promise<void> {
  if (ctx.flags.clear) {
    await controlOrFail(ctx, () => clearLogs(ctx, LOG_NAMES));
    show(
      'service logs',
      [
        ['cleared', LOG_NAMES.join(', ')],
        ['next', 'ocproxy service logs'],
      ],
      ctx.opts,
      { cleared: LOG_NAMES },
    );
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
      show(
        'service enable',
        [
          ['platform', ctx.runtime.system.platform],
          ['hook', file],
          ['boot', bootHint(ctx.runtime.system.platform)],
        ],
        ctx.opts,
        {
          enabled: true,
          platform: ctx.runtime.system.platform,
          hook: file,
          boot: bootHint(ctx.runtime.system.platform),
        },
      );
      return;
    }
    case 'disable': {
      const file = autostartPath(ctx);
      await disableAutostart(ctx);
      show(
        'service disable',
        [
          ['platform', ctx.runtime.system.platform],
          ['hook', file],
          ['autostart', 'off'],
        ],
        ctx.opts,
        { enabled: false, platform: ctx.runtime.system.platform, hook: file },
      );
      return;
    }
    case 'logs':
      return serviceLogs(ctx, args.slice(1));
    default:
      fail(`service ${sub}: unknown subcommand (start|stop|restart|status|logs|enable|disable)`, ctx.opts);
  }
}
