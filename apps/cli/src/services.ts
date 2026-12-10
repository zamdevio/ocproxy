import { rotateIfNeeded, serviceLogFile, serviceStateFile } from '@ocproxy/core';
import { fail, ok, print } from './output';
import type { CliContext } from './types';

export type ServiceName = 'proxy' | 'gateway' | 'cloudflared';

export interface ServiceRecord {
  name: ServiceName;
  pid: number;
  port: number;
  host: string;
  startedAt: number;
  entry: string;
  configFile?: string;
  logFile: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function stateFile(ctx: CliContext, name: ServiceName): string {
  return serviceStateFile(ctx.runtime, ctx.paths, name);
}

export function logFile(ctx: CliContext, name: ServiceName): string {
  return serviceLogFile(ctx.runtime, ctx.paths, name);
}

/** The current trycloudflare quick-tunnel URL, if cloudflared has printed one. */
export function quickTunnelUrl(ctx: CliContext): string | null {
  try {
    const text = ctx.runtime.fs.readText(logFile(ctx, 'cloudflared'));
    const matches = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/gi);
    return matches ? (matches[matches.length - 1] as string) : null;
  } catch {
    return null;
  }
}

export function readService(ctx: CliContext, name: ServiceName): ServiceRecord | null {
  const file = stateFile(ctx, name);
  if (ctx.runtime.fs.statKind(file) !== 'file') return null;
  try {
    return JSON.parse(ctx.runtime.fs.readText(file)) as ServiceRecord;
  } catch {
    return null;
  }
}

export function isRunning(ctx: CliContext, record: ServiceRecord | null): record is ServiceRecord {
  return Boolean(record) && ctx.runtime.process.isAlive((record as ServiceRecord).pid);
}

function writeService(ctx: CliContext, record: ServiceRecord): void {
  ctx.runtime.fs.mkdirp(ctx.paths.runtime);
  ctx.runtime.fs.writeText(stateFile(ctx, record.name), `${JSON.stringify(record, null, 2)}\n`);
}

export function clearService(ctx: CliContext, name: ServiceName): void {
  const file = stateFile(ctx, name);
  if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.deleteFile(file);
}

export async function pickPort(ctx: CliContext, preferred: number, host: string): Promise<number> {
  for (let port = preferred; port < preferred + 20; port++) {
    if (await ctx.runtime.server.isPortAvailable(port, host)) return port;
  }
  fail(`no free port in ${preferred}-${preferred + 19} on ${host}`, ctx.opts);
}

export async function startService(
  ctx: CliContext,
  name: ServiceName,
  options: {
    entryArgs: string[];
    preferredPort: number;
    host: string;
    foreground?: boolean;
    foregroundRun?: () => void | Promise<void>;
    configFile?: string;
    command?: { exec: string; args: string[] };
  },
): Promise<void> {
  const existing = readService(ctx, name);
  if (isRunning(ctx, existing)) {
    ok(`${name} already running (pid ${existing.pid}) on http://${existing.host}:${existing.port}`, ctx.opts);
    if (!ctx.opts.json) print('  logs: ocproxy service logs --follow', ctx.opts);
    return;
  }
  clearService(ctx, name);

  const port = await pickPort(ctx, options.preferredPort, options.host);
  const entry = ctx.runtime.system.argv[1] ?? 'ocproxy';

  if (options.foreground) {
    const record: ServiceRecord = {
      name,
      pid: ctx.runtime.system.pid,
      port,
      host: options.host,
      startedAt: ctx.runtime.system.now(),
      entry,
      configFile: options.configFile,
      logFile: logFile(ctx, name),
    };
    writeService(ctx, record);
    const shutdown = () => clearService(ctx, name);
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    ok(`${name} in the foreground on http://${options.host}:${port}`, ctx.opts);
    await options.foregroundRun?.();
    return;
  }

  ctx.runtime.fs.mkdirp(ctx.paths.logs);
  // Keep the previous run's log as .1 (and older copies bounded) instead of
  // growing one file forever; the running process holds the fd, so rotation
  // happens here, at start.
  rotateIfNeeded(ctx.runtime, logFile(ctx, name), { maxBytes: 10 * 1024 * 1024, keep: 2 });
  const exec = options.command?.exec ?? ctx.runtime.system.execPath;
  const commandArgs = options.command?.args ?? [
    entry,
    ...options.entryArgs,
    '--port',
    String(port),
    '--host',
    options.host,
  ];
  const pid = ctx.runtime.process.spawnDetached(exec, commandArgs, {
    cwd: ctx.runtime.system.cwd(),
    logFile: logFile(ctx, name),
  });
  if (!pid) fail(`could not start ${name}`, ctx.opts);

  const record: ServiceRecord = {
    name,
    pid,
    port,
    host: options.host,
    startedAt: ctx.runtime.system.now(),
    entry,
    configFile: options.configFile,
    logFile: logFile(ctx, name),
  };
  writeService(ctx, record);

  await sleep(400);
  if (!ctx.runtime.process.isAlive(pid)) {
    clearService(ctx, name);
    fail(`${name} exited during startup; see ${record.logFile}`, ctx.opts);
  }
  ok(`${name} started (pid ${pid}) on http://${options.host}:${port}`, ctx.opts);
  if (!ctx.opts.json) print('  logs: ocproxy service logs --follow', ctx.opts);
}

export async function stopService(ctx: CliContext, name: ServiceName): Promise<void> {
  const record = readService(ctx, name);
  if (!isRunning(ctx, record)) {
    clearService(ctx, name);
    ok(`${name} is not running`, ctx.opts);
    return;
  }
  ctx.runtime.process.kill(record.pid, 'SIGTERM');
  for (let i = 0; i < 20; i++) {
    if (!ctx.runtime.process.isAlive(record.pid)) break;
    await sleep(100);
  }
  if (ctx.runtime.process.isAlive(record.pid)) {
    ctx.runtime.process.kill(record.pid, 'SIGKILL');
    await sleep(100);
  }
  clearService(ctx, name);
  ok(`${name} stopped (pid ${record.pid})`, ctx.opts);
}

export async function serviceStatus(ctx: CliContext, name: ServiceName): Promise<void> {
  const record = readService(ctx, name);
  const running = isRunning(ctx, record);
  let health: string | null = null;
  if (running) {
    try {
      const res = await ctx.runtime.network.fetch(new URL('/health', `http://${record.host}:${record.port}`), {
        signal: AbortSignal.timeout(2000),
      });
      health = `HTTP ${res.status}`;
    } catch {
      health = 'unreachable';
    }
  }
  if (ctx.opts.json) {
    print({ name, running, pid: record?.pid ?? null, port: record?.port ?? null, health }, ctx.opts);
    return;
  }
  print(
    running
      ? `${name}: running  pid ${record.pid}  http://${record.host}:${record.port}  health ${health ?? '-'}`
      : `${name}: stopped`,
    ctx.opts,
  );
}

export async function logsService(
  ctx: CliContext,
  name: ServiceName,
  options: { follow?: boolean; lines?: number },
): Promise<void> {
  const file = logFile(ctx, name);
  if (ctx.runtime.fs.statKind(file) !== 'file') fail(`no log file yet: ${file}`, ctx.opts);
  const all = ctx.runtime.fs.readText(file).split('\n');
  const tail = all
    .slice(-(options.lines ?? 50))
    .join('\n')
    .trim();
  process.stdout.write(tail ? `${tail}\n` : '(log is empty)\n');
  if (!options.follow) return;

  let offset = ctx.runtime.fs.readText(file).length;
  setInterval(() => {
    const current = ctx.runtime.fs.readText(file);
    if (current.length <= offset) return;
    process.stdout.write(current.slice(offset));
    offset = current.length;
  }, 1000);
}
