import { createConfigStore, loadConfig } from '@ocproxy/core';
import { fail, show } from '../output';
import { clearService, isRunning, readService, stopServiceQuiet } from '../services';
import type { CliContext } from '../types';
import { nodeCounts, readNodeStore } from './nodes';

/**
 * Node pool is mounted at `/gateway` on the main service. Control is attach /
 * detach (on|off), matching Tailscale UX — never a second supervised daemon.
 */

function gatewayEnabled(ctx: CliContext): boolean {
  try {
    return loadConfig(ctx.configFile, ctx.runtime).gateway?.enabled !== false;
  } catch {
    return true;
  }
}

function setGatewayEnabled(ctx: CliContext, enabled: boolean): void {
  createConfigStore(ctx.configFile, ctx.runtime).update((cfg) => {
    cfg.gateway = { ...(cfg.gateway ?? {}), enabled };
  });
}

async function stopLegacyDaemon(ctx: CliContext): Promise<boolean> {
  const record = readService(ctx, 'gateway');
  if (!isRunning(ctx, record)) {
    clearService(ctx, 'gateway');
    return false;
  }
  await stopServiceQuiet(ctx, 'gateway');
  return true;
}

function warnLegacyFlags(ctx: CliContext): void {
  if (ctx.opts.quiet) return;
  if (ctx.flags.port !== undefined || ctx.flags.host !== undefined || ctx.flags.fg || ctx.flags.foreground) {
    process.stderr.write(
      '[ocproxy] warning: --port/--host/--fg are ignored; the pool lives at /gateway on the main service\n',
    );
  }
  if (ctx.flags.port !== undefined && Number(ctx.flags.port) === 7412) {
    process.stderr.write(
      '[ocproxy] warning: port 7412 is deprecated; use `ocproxy gateway on|off` and `ocproxy service start`\n',
    );
  }
}

function serviceBind(ctx: CliContext): { host: string; port: number; running: boolean; pid: number | null } {
  const proxy = readService(ctx, 'proxy');
  const running = isRunning(ctx, proxy);
  let configuredHost = '127.0.0.1';
  let configuredPort = 7410;
  try {
    const cfg = loadConfig(ctx.configFile, ctx.runtime);
    configuredHost = cfg.host;
    configuredPort = cfg.port;
  } catch {
    /* status still reports */
  }
  return {
    host: running ? proxy.host : configuredHost,
    port: running ? proxy.port : configuredPort,
    running,
    pid: running ? proxy.pid : null,
  };
}

function poolUrl(host: string, port: number): string {
  return `http://${host}:${port}/gateway`;
}

export async function gatewayServeCommand(ctx: CliContext): Promise<void> {
  fail(
    'standalone gateway process removed: the pool is at /gateway on the main service. Use: ocproxy gateway on && ocproxy service start',
    ctx.opts,
  );
}

async function showStatus(ctx: CliContext, title = 'gateway'): Promise<void> {
  const enabled = gatewayEnabled(ctx);
  const bind = serviceBind(ctx);
  const url = poolUrl(bind.host, bind.port);
  const counts = nodeCounts(readNodeStore(ctx), ctx.runtime.system.now());
  const legacy = readService(ctx, 'gateway');
  const legacyRunning = isRunning(ctx, legacy);

  let health: string | null = null;
  if (bind.running && enabled) {
    try {
      const probeHost = bind.host === '0.0.0.0' || bind.host === '::' || bind.host === '[::]' ? '127.0.0.1' : bind.host;
      const hostPart = probeHost.includes(':') && !probeHost.startsWith('[') ? `[${probeHost}]` : probeHost;
      const res = await ctx.runtime.network.fetch(new URL('/gateway/health', `http://${hostPart}:${bind.port}`), {
        signal: AbortSignal.timeout(2000),
      });
      health = `HTTP ${res.status}`;
    } catch {
      health = 'unreachable';
    }
  } else if (!enabled) {
    health = 'detached';
  } else {
    health = 'service down';
  }

  if (legacyRunning && !ctx.opts.quiet) {
    process.stderr.write(
      `[ocproxy] warning: a legacy gateway daemon is still running on ${legacy.host}:${legacy.port}; clearing it with: ocproxy gateway off\n`,
    );
  }

  const state = !enabled ? 'off' : bind.running ? 'on' : 'on (service down)';
  show(
    title,
    [
      ['state', state],
      ['enabled', enabled ? 'yes' : 'no'],
      ['pool', url],
      ['service', bind.running ? `http://${bind.host}:${bind.port}` : 'stopped'],
      ['health', health ?? '-'],
      ['nodes ready', `${counts.ready}/${counts.total}`],
      ['cooling', String(counts.cooling)],
      ['capped', String(counts.capped)],
      ['disabled', String(counts.disabled)],
      ...(legacyRunning ? ([['legacy 7412', `still running pid ${legacy.pid}`]] as Array<[string, string]>) : []),
      ['next', !enabled ? 'ocproxy gateway on' : bind.running ? 'ocproxy gateway off' : 'ocproxy service start'],
    ],
    ctx.opts,
    {
      name: 'gateway',
      state,
      enabled,
      mode: 'in-process',
      url,
      prefix: '/gateway',
      health,
      host: bind.host,
      port: bind.port,
      service_running: bind.running,
      service_pid: bind.pid,
      legacy_7412: legacyRunning
        ? { running: true, pid: legacy.pid, host: legacy.host, port: legacy.port }
        : { running: false },
      nodes: counts,
    },
  );
}

async function attach(ctx: CliContext, label: string): Promise<void> {
  warnLegacyFlags(ctx);
  const stoppedLegacy = await stopLegacyDaemon(ctx);
  setGatewayEnabled(ctx, true);
  const bind = serviceBind(ctx);
  const url = poolUrl(bind.host, bind.port);
  const counts = nodeCounts(readNodeStore(ctx), ctx.runtime.system.now());
  show(
    label,
    [
      ['state', 'on'],
      ['pool', url],
      ['service', bind.running ? `http://${bind.host}:${bind.port}` : 'stopped (flag set for next start)'],
      ['nodes ready', `${counts.ready}/${counts.total}`],
      ...(stoppedLegacy ? ([['legacy 7412', 'stopped']] as Array<[string, string]>) : []),
      ['next', bind.running ? 'ocproxy gateway status' : 'ocproxy service start'],
    ],
    ctx.opts,
    {
      name: 'gateway',
      state: 'on',
      enabled: true,
      mode: 'in-process',
      url,
      prefix: '/gateway',
      service_running: bind.running,
      legacy_7412_stopped: stoppedLegacy,
      nodes: counts,
    },
  );
}

async function detach(ctx: CliContext, label: string): Promise<void> {
  warnLegacyFlags(ctx);
  const stoppedLegacy = await stopLegacyDaemon(ctx);
  setGatewayEnabled(ctx, false);
  const bind = serviceBind(ctx);
  show(
    label,
    [
      ['state', 'off'],
      ['pool', 'detached (/gateway → 404)'],
      ['service', bind.running ? `still running on http://${bind.host}:${bind.port}` : 'stopped'],
      ...(stoppedLegacy ? ([['legacy 7412', 'stopped']] as Array<[string, string]>) : []),
      ['note', 'nodes registry unchanged; inventory ≠ pool attach'],
      ['next', 'ocproxy gateway on'],
    ],
    ctx.opts,
    {
      name: 'gateway',
      state: 'off',
      enabled: false,
      mode: 'in-process',
      service_running: bind.running,
      legacy_7412_stopped: stoppedLegacy,
    },
  );
}

export async function gatewayCommand(ctx: CliContext, args: string[]): Promise<void> {
  let sub = args[0] ?? 'status';
  if (sub === 'up') sub = 'on';
  if (sub === 'down') sub = 'off';
  // Deprecated daemon verbs → attach/detach aliases
  if (sub === 'start' || sub === 'restart') {
    if (!ctx.opts.quiet) {
      process.stderr.write('[ocproxy] warning: gateway start/restart is deprecated; use `ocproxy gateway on`\n');
    }
    sub = 'on';
  }
  if (sub === 'stop') {
    if (!ctx.opts.quiet) {
      process.stderr.write('[ocproxy] warning: gateway stop is deprecated; use `ocproxy gateway off`\n');
    }
    sub = 'off';
  }

  if (sub === 'on') return attach(ctx, 'gateway on');
  if (sub === 'off') return detach(ctx, 'gateway off');
  if (sub === 'status') return showStatus(ctx);

  fail(`gateway ${sub}: unknown subcommand (on|off|status)`, ctx.opts);
}
