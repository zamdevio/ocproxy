import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VERSION, loadConfig } from '@ocproxy/core';
import { fail, ok, print, warn } from '../output';
import { refreshAutostart } from '../service/autostart';
import { findPortOwners, looksLikeOcproxy } from '../service/port';
import { isRunning, readService, startService, stopOwner, stopServiceQuiet } from '../service/services';
import { style } from '../style';
import { ensureTunnel } from '../tunnel/control';
import type { CliContext } from '../types';

const RELEASES = 'https://api.github.com/repos/zamdevio/ocproxy/releases/latest';
const PACKAGE_LATEST = 'https://registry.npmjs.org/@zamdevio/ocproxy/latest';

interface ReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface ReleaseInfo {
  tag_name?: string;
  html_url?: string;
  assets?: ReleaseAsset[];
}

function parseSemver(version: string): { core: number[]; prerelease: string[] } {
  const [corePart, ...rest] = version.trim().replace(/^v/, '').split(/[+-]/);
  const core = (corePart ?? '').split('.').map((part) => Number(part) || 0);
  const prerelease = rest.length && rest[0] ? rest[0].split('.') : [];
  return { core, prerelease };
}

export function newer(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < Math.max(a.core.length, b.core.length); i++) {
    const left = a.core[i] ?? 0;
    const right = b.core[i] ?? 0;
    if (left !== right) return left > right;
  }
  // Same core: absence of a prerelease is newer than any prerelease.
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return false;
  if (a.prerelease.length === 0) return true;
  if (b.prerelease.length === 0) return false;
  for (let i = 0; i < Math.max(a.prerelease.length, b.prerelease.length); i++) {
    const left = a.prerelease[i];
    const right = b.prerelease[i];
    if (left === undefined) return false;
    if (right === undefined) return true;
    if (left === right) continue;
    const ln = Number(left);
    const rn = Number(right);
    if (Number.isInteger(ln) && Number.isInteger(rn)) return ln > rn;
    return left > right;
  }
  return false;
}

export type InstallKind = 'binary' | 'package' | 'source';

/** Shown when `upgrade --apply` is refused for a source / workspace checkout. */
export const SOURCE_APPLY_REFUSAL =
  'this binary was built from source; upgrade apply only works for installed binaries';

/** One-line hint printed after the refusal, before package-manager options. */
export const SOURCE_BUILD_HINT =
  '  from source: git pull && pnpm install && pnpm cli:build  (then restart the shell / service)';

/**
 * Classify how this process was launched.
 * Workspace `apps/cli` paths (src or dist) count as source so `--apply` cannot
 * pretend to swap a release binary and leave PATH on an older install.
 */
export function installKindFromArgv(script: string): InstallKind {
  // Normalize Windows and POSIX separators so detection works cross-platform.
  const normalized = script.replace(/[/\\]/g, path.sep);
  const cliMarker = `${path.sep}apps${path.sep}cli${path.sep}`;
  const nmMarker = `${path.sep}node_modules${path.sep}`;
  const inWorkspaceCli = normalized.includes(cliMarker) && !normalized.includes(nmMarker);
  if (inWorkspaceCli || normalized.endsWith(`${path.sep}index.ts`) || normalized.endsWith('index.ts')) {
    return 'source';
  }
  if (normalized.endsWith('.js')) return 'package';
  return 'binary';
}

function installKind(): InstallKind {
  return installKindFromArgv(process.argv[1] ?? '');
}

export type RecommendedUpgradeMethod = 'apply' | 'pnpm' | 'npm' | 'bun' | null;

/**
 * Pick the upgrade line that matches how this process was installed.
 * Binary → `--apply` (GitHub swap). Package → the owning package manager.
 * Never mark `--apply` as recommended for a pnpm/npm/bun global install.
 */
export function recommendedUpgradeMethod(
  kind: InstallKind,
  argvPath: string = process.argv[1] ?? '',
): RecommendedUpgradeMethod {
  if (kind === 'binary') return 'apply';
  if (kind === 'source') return null;
  if (kind === 'package') {
    const normalized = argvPath.replace(/\\/g, '/').toLowerCase();
    if (normalized.includes('/pnpm/') || normalized.includes('/.local/share/pnpm/')) return 'pnpm';
    if (normalized.includes('/.bun/') || normalized.includes('/bun/')) return 'bun';
    return 'npm';
  }
  return null;
}

function recommendedSuffix(method: RecommendedUpgradeMethod, current: RecommendedUpgradeMethod): string {
  return method !== null && method === current ? `  ${style.dim(style.green('(recommended)'))}` : '';
}

/** Color the update-available block (TTY only; style no-ops otherwise). */
export function formatUpdateAvailableHeader(current: string, latest: string): string {
  return `${style.dim('update available:')} ${style.cyan(current)} ${style.dim('->')} ${style.cyan(latest)}`;
}

export function formatUpdateOptionLine(
  label: string,
  command: string,
  method: RecommendedUpgradeMethod,
  recommended: RecommendedUpgradeMethod,
): string {
  const isRec = method !== null && method === recommended;
  const labelCol = style.dim(`${label}:`.padEnd(7));
  const body = isRec ? style.cyan(command) : command;
  return `  ${labelCol}${body}${recommendedSuffix(method, recommended)}`;
}

/** Pin the exact release — `@latest` can lag or skip fresh publishes (PM release-age gates). */
export function packageInstallSpec(version: string): string {
  return `@zamdevio/ocproxy@${version}`;
}

export function packageManagerInstallCommand(
  manager: 'pnpm' | 'npm' | 'bun',
  version: string,
): { command: string; args: string[]; display: string } {
  const spec = packageInstallSpec(version);
  if (manager === 'pnpm') {
    return { command: 'pnpm', args: ['add', '-g', spec], display: `pnpm add -g ${spec}` };
  }
  if (manager === 'npm') {
    return { command: 'npm', args: ['install', '-g', spec], display: `npm i -g ${spec}` };
  }
  if (manager === 'bun') {
    return { command: 'bun', args: ['add', '-g', spec], display: `bun add -g ${spec}` };
  }
  const _exhaustive: never = manager;
  return _exhaustive;
}

function printUpdateOptions(
  ctx: CliContext,
  latest: string,
  releaseUrl?: string,
  kind: InstallKind = installKind(),
): void {
  const recommended = recommendedUpgradeMethod(kind);
  print(formatUpdateAvailableHeader(VERSION, latest), ctx.opts);
  print(formatUpdateOptionLine('apply', 'ocproxy upgrade --apply', 'apply', recommended), ctx.opts);
  print(
    formatUpdateOptionLine('pnpm', packageManagerInstallCommand('pnpm', latest).display, 'pnpm', recommended),
    ctx.opts,
  );
  print(
    formatUpdateOptionLine('npm', packageManagerInstallCommand('npm', latest).display, 'npm', recommended),
    ctx.opts,
  );
  print(
    formatUpdateOptionLine('bun', packageManagerInstallCommand('bun', latest).display, 'bun', recommended),
    ctx.opts,
  );
  if (releaseUrl) print(`  ${style.dim('release:')} ${style.cyan(releaseUrl)}`, ctx.opts);
}

/** Refuse `--apply` for source builds: error, build hint, then package-manager lines. */
export function printSourceApplyRefusal(ctx: CliContext, latest: string, releaseUrl?: string): never {
  // JSON path: fold the hint into the error (fail exits immediately).
  if (ctx.opts.json || ctx.opts.jsonErrors) {
    fail(`${SOURCE_APPLY_REFUSAL} (${SOURCE_BUILD_HINT.trim()})`, ctx.opts);
  }
  print(formatUpdateAvailableHeader(VERSION, latest), ctx.opts);
  // Mirror fail() chrome but continue so the hint + package lines can follow.
  if (!ctx.opts.silent) {
    const tag = `${style.dim('[')}${style.bold(style.cyan('ocproxy'))}${style.dim(']')} ${style.dim('[')}${style.red('error')}${style.dim(']')}`;
    process.stderr.write(`${tag} ${SOURCE_APPLY_REFUSAL}\n`);
  }
  print(style.dim(SOURCE_BUILD_HINT), ctx.opts);
  print(formatUpdateOptionLine('pnpm', packageManagerInstallCommand('pnpm', latest).display, null, null), ctx.opts);
  print(formatUpdateOptionLine('npm', packageManagerInstallCommand('npm', latest).display, null, null), ctx.opts);
  print(formatUpdateOptionLine('bun', packageManagerInstallCommand('bun', latest).display, null, null), ctx.opts);
  if (releaseUrl) print(`  ${style.dim('release:')} ${style.cyan(releaseUrl)}`, ctx.opts);
  process.exit(1);
}

function assetName(platform: string, arch: string): string {
  const cpu = arch === 'arm64' ? 'arm64' : 'x64';
  if (platform === 'win32') return 'ocproxy-windows-x64.zip';
  if (platform === 'darwin') return `ocproxy-darwin-${cpu}.tar.gz`;
  return `ocproxy-linux-${cpu}.tar.gz`;
}

function binaryName(platform: string, arch: string): string {
  const cpu = arch === 'arm64' ? 'arm64' : 'x64';
  if (platform === 'win32') return 'ocproxy-windows-x64.exe';
  if (platform === 'darwin') return `ocproxy-darwin-${cpu}`;
  return `ocproxy-linux-${cpu}`;
}

/** Human-facing download progress line (TTY apply path). */
export function formatUpgradeDownloadProgress(received: number, total: number | null): string {
  if (total != null && total > 0) {
    const pct = Math.min(100, Math.floor((100 * received) / total));
    const width = 24;
    const filled = Math.max(0, Math.min(width, Math.round((pct / 100) * width)));
    const bar = `${'#'.repeat(filled)}${'-'.repeat(width - filled)}`;
    return `download [${bar}] ${pct}%`;
  }
  const kib = Math.max(0, Math.floor(received / 1024));
  return `download ${kib} KiB`;
}

/**
 * One stderr frame for download progress.
 * Always `\r` + text + clear-to-EOL so the final paint replaces the in-place
 * line instead of appending a second copy (the old final path wrote without
 * `\r`, which duplicated `100%` on the same line).
 */
export function buildUpgradeDownloadProgressWrite(
  received: number,
  total: number | null,
  opts: { final?: boolean; prefix?: string } = {},
): string {
  const prefix = opts.prefix ?? '[ocproxy] [ok]';
  const body = `${prefix} ${formatUpgradeDownloadProgress(received, total)}`;
  // \x1b[K = erase to end of line (covers shorter→longer % flips on Win/Unix TTYs)
  const frame = `\r${body}\x1b[K`;
  return opts.final ? `${frame}\n` : frame;
}

function downloadProgressEnabled(ctx: CliContext): boolean {
  return !ctx.opts.quiet && !ctx.opts.silent && !ctx.opts.json && Boolean(process.stderr.isTTY);
}

function writeDownloadProgress(ctx: CliContext, received: number, total: number | null, final = false): void {
  if (!downloadProgressEnabled(ctx)) return;
  const tag = `${style.dim('[')}${style.bold(style.cyan('ocproxy'))}${style.dim(']')} ${style.dim('[')}${style.green('ok')}${style.dim(']')}`;
  process.stderr.write(buildUpgradeDownloadProgressWrite(received, total, { final, prefix: tag }));
}

async function download(ctx: CliContext, url: string, opts: { progress?: boolean } = {}): Promise<Uint8Array> {
  const res = await ctx.runtime.network.fetch(url, {
    headers: { 'user-agent': `ocproxy/${VERSION}` },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) fail(`download failed (HTTP ${res.status})`, ctx.opts);

  const totalHeader = res.headers.get('content-length');
  const total = totalHeader ? Number(totalHeader) : Number.NaN;
  const knownTotal = Number.isFinite(total) && total > 0 ? total : null;
  // Checksums / tiny files: never paint a second "100%" bar after the archive.
  const wantProgress =
    opts.progress !== false && downloadProgressEnabled(ctx) && (knownTotal === null || knownTotal >= 64 * 1024);
  const body = res.body;
  if (!body || !wantProgress) {
    return new Uint8Array(await res.arrayBuffer());
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let lastPaint = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      const now = Date.now();
      if (now - lastPaint >= 80) {
        writeDownloadProgress(ctx, received, knownTotal);
        lastPaint = now;
      }
    }
  }
  writeDownloadProgress(ctx, received, knownTotal, true);
  const out = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function extract(ctx: CliContext, archive: string, dest: string): Promise<void> {
  const tar = await ctx.runtime.process.run('tar', ['-xf', archive, '-C', dest], { timeoutMs: 30_000 });
  if (tar.exitCode === 0) return;
  const unzip = await ctx.runtime.process.run('unzip', ['-o', archive, '-d', dest], { timeoutMs: 30_000 });
  if (unzip.exitCode !== 0) fail('could not extract the release archive (need tar or unzip)', ctx.opts);
}

export type UpgradeServicePlan = {
  proxy: boolean;
  tunnel: boolean;
  host: string;
  port: number;
  bindReason?: 'tailscale-direct' | 'flag';
  tunnelMode?: 'quick' | 'named' | null;
};

/** One clean status line for upgrade service stop/start (no subcommand dump). */
export function formatUpgradeServiceStep(phase: 'stopping' | 'starting', succeeded: boolean): string {
  return succeeded ? `${phase} service: ok` : `${phase} service: failed`;
}

/**
 * Orphaned-runner classification for the upgrade restart.
 * An owner is an orphan when it looks like ocproxy and is neither the tracked
 * proxy pid nor this process. Non-ocproxy holders are never touched.
 */
export function orphanOwnerPids(
  owners: Array<{ pid: number; command: string; ocproxy: boolean }>,
  trackedPid: number | null,
  selfPid: number,
): number[] {
  const known = new Set<number>();
  if (trackedPid) known.add(trackedPid);
  known.add(selfPid);
  return owners.filter((o) => o.ocproxy && !known.has(o.pid)).map((o) => o.pid);
}

/** Warn + terminate orphaned ocproxy runners holding the upgrade port. */
export async function reapOrphanRunners(ctx: CliContext, plan: UpgradeServicePlan): Promise<void> {
  const owners = await findPortOwners(ctx, plan.port);
  const tracked = readService(ctx, 'proxy');
  const orphans = orphanOwnerPids(owners, tracked?.pid ?? null, ctx.runtime.system.pid);
  for (const pid of orphans) {
    warn(`reaping orphaned ocproxy runner pid ${pid} holding port ${plan.port}`, ctx.opts);
    try {
      await stopOwner(ctx, pid);
    } catch {
      warn(`could not stop orphaned pid ${pid}; continuing`, ctx.opts);
    }
  }
}

function snapshotServicePlan(ctx: CliContext): UpgradeServicePlan {
  const record = readService(ctx, 'proxy');
  const tunnel = readService(ctx, 'cloudflared');
  let configPort = 7410;
  try {
    configPort = Number(loadConfig(ctx.configFile, ctx.runtime).port ?? 7410);
  } catch {
    /* keep default in the plan */
  }
  return {
    proxy: isRunning(ctx, record),
    tunnel: isRunning(ctx, tunnel),
    host: record?.host ?? '127.0.0.1',
    port: isRunning(ctx, record) ? (record?.port ?? configPort) : configPort,
    bindReason: record?.bindReason,
    tunnelMode: isRunning(ctx, tunnel) ? (tunnel?.mode ?? null) : null,
  };
}

async function withSilentCli<T>(ctx: CliContext, fn: () => Promise<T>): Promise<T> {
  const silent = ctx.opts.silent;
  const quiet = ctx.opts.quiet;
  ctx.opts.silent = true;
  ctx.opts.quiet = true;
  try {
    return await fn();
  } finally {
    ctx.opts.silent = silent;
    ctx.opts.quiet = quiet;
  }
}

/** Stop supervised services without leaking `service stop` tables. */
export async function stopServicesForUpgrade(ctx: CliContext, plan: UpgradeServicePlan): Promise<void> {
  if (!plan.proxy && !plan.tunnel) return;
  try {
    await withSilentCli(ctx, async () => {
      if (plan.proxy) await stopServiceQuiet(ctx, 'proxy');
      if (plan.tunnel) await stopServiceQuiet(ctx, 'cloudflared');
    });
    ok(formatUpgradeServiceStep('stopping', true), ctx.opts);
  } catch (e) {
    ok(formatUpgradeServiceStep('stopping', false), ctx.opts);
    fail(`could not stop the service: ${String((e as Error).message)}`, ctx.opts);
  }
}

/** Target binary path for rollback decisions (this running executable). */
function runningBinaryPath(): string {
  return process.execPath;
}

/** Start supervised services without leaking `service start` tables. */
export async function startServicesForUpgrade(
  ctx: CliContext,
  plan: UpgradeServicePlan,
  onFatal?: () => void | Promise<void>,
): Promise<void> {
  if (!plan.proxy && !plan.tunnel) return;
  try {
    await withSilentCli(ctx, async () => {
      if (plan.proxy) {
        // Transient bind races (a just-killed socket lingering, an orphan dying
        // slowly) retry once before the upgrade is treated as failed.
        try {
          await startService(ctx, 'proxy', {
            entryArgs: ['__serve'],
            preferredPort: plan.port,
            host: plan.host,
            bindReason: plan.bindReason,
            configFile: ctx.configFile,
            exactPort: true,
          });
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 800));
          await startService(ctx, 'proxy', {
            entryArgs: ['__serve'],
            preferredPort: plan.port,
            host: plan.host,
            bindReason: plan.bindReason,
            configFile: ctx.configFile,
            exactPort: true,
          });
        }
      }
      if (plan.tunnel) {
        await ensureTunnel(ctx, {
          port: plan.port,
          forceQuick: plan.tunnelMode === 'quick',
          rotate: plan.tunnelMode === 'quick',
        });
      }
      if (plan.proxy) await refreshAutostart(ctx);
    });
    ok(formatUpgradeServiceStep('starting', true), ctx.opts);
  } catch (e) {
    ok(formatUpgradeServiceStep('starting', false), ctx.opts);
    if (onFatal) await onFatal();
    fail(`could not start the service: ${String((e as Error).message)}`, ctx.opts);
  }
}

async function restartIfRunning(ctx: CliContext): Promise<void> {
  const plan = snapshotServicePlan(ctx);
  if (plan.proxy || plan.tunnel) await reapOrphanRunners(ctx, plan);
  await stopServicesForUpgrade(ctx, plan);
  await startServicesForUpgrade(ctx, plan);
}

/** Prefer the PM that owns this install, then fall back. Always pin an exact version. */
export function packageApplyAttempts(
  version: string,
  argvPath: string = process.argv[1] ?? '',
): Array<{ command: string; args: string[]; display: string }> {
  const order: Array<'pnpm' | 'npm' | 'bun'> = ['pnpm', 'bun', 'npm'];
  const preferred = recommendedUpgradeMethod('package', argvPath);
  if (preferred === 'pnpm' || preferred === 'npm' || preferred === 'bun') {
    const rest = order.filter((name) => name !== preferred);
    return [preferred, ...rest].map((name) => packageManagerInstallCommand(name, version));
  }
  return order.map((name) => packageManagerInstallCommand(name, version));
}

async function applyPackage(ctx: CliContext, version: string): Promise<void> {
  const attempts = packageApplyAttempts(version);
  const failures: string[] = [];
  for (const attempt of attempts) {
    const result = await ctx.runtime.process.run(attempt.command, attempt.args, { timeoutMs: 120_000 });
    if (result.exitCode === 0) return;
    const detail = result.stderr.trim().split('\n').filter(Boolean).at(-1);
    failures.push(detail ? `${attempt.command}: ${detail}` : `${attempt.command} exited ${result.exitCode}`);
  }
  fail(`could not install ${packageInstallSpec(version)} (${failures.join('; ')})`, ctx.opts);
}

async function latestPackageVersion(ctx: CliContext): Promise<string | null> {
  let lastError = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await ctx.runtime.network.fetch(PACKAGE_LATEST, {
        headers: { accept: 'application/json', 'user-agent': `ocproxy/${VERSION}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 404) return null;
      if (res.ok) {
        const body = (await res.json()) as { version?: string };
        return body.version ?? null;
      }
      lastError = `HTTP ${res.status}`;
      if (res.status < 500) break;
    } catch (e) {
      lastError = String((e as Error).message);
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
  fail(`could not check the npm package: ${lastError || 'network error'}`, ctx.opts);
  return null;
}

function webInstallDir(ctx: CliContext, destDir: string): string {
  const sidecar = path.join(destDir, 'ocproxy.webdir');
  if (fs.existsSync(sidecar)) {
    const recorded = fs.readFileSync(sidecar, 'utf8').trim();
    if (recorded) return recorded;
  }
  const custom = process.env.OCPROXY_WEB_DIR;
  if (custom) return path.resolve(custom);
  return path.join(ctx.paths.data, 'web');
}

function installWeb(ctx: CliContext, webSrc: string, destDir: string): void {
  if (!fs.existsSync(webSrc)) return;
  const webDest = webInstallDir(ctx, destDir);
  fs.mkdirSync(path.dirname(webDest), { recursive: true });
  fs.rmSync(webDest, { recursive: true, force: true });
  fs.cpSync(webSrc, webDest, { recursive: true });
}

/** Quote a path for cmd.exe (`"..."`; embedded quotes doubled). */
export function cmdQuote(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/**
 * Quiet .cmd finish helper for Win32 self-replace.
 * No interactive prompts; all noise goes to upgrade.log. Launched via the
 * `cmd /c start "" /b` trampoline so it outlives the Bun-compiled CLI
 * (plain `detached: true` + PowerShell dies immediately on Windows).
 */
export function buildWindowsUpgradeFinishScript(opts: {
  waitPid: number;
  stagedPath: string;
  targetPath: string;
  /** Restart supervised proxy after the swap (quiet; no interactive console). */
  startProxyAfter?: boolean;
  /** Restart supervised tunnel after the swap. */
  startTunnelAfter?: boolean;
  /** Preserve the config path/bind/port the service ran with. */
  configPath?: string;
  host?: string;
  port?: number;
  tunnelMode?: 'quick' | 'named' | null;
  /** Optional log path (defaults next to the target as upgrade.log). */
  logPath?: string;
}): string {
  const staged = cmdQuote(opts.stagedPath);
  const target = cmdQuote(opts.targetPath);
  const targetOld = cmdQuote(`${opts.targetPath}.old`);
  const log = cmdQuote(opts.logPath ?? `${opts.targetPath}.upgrade.log`);
  const lines = [
    '@echo off',
    'setlocal EnableExtensions',
    `set "WAITPID=${opts.waitPid}"`,
    `set "STAGED=${opts.stagedPath}"`,
    `set "TARGET=${opts.targetPath}"`,
    `set "LOG=${opts.logPath ?? `${opts.targetPath}.upgrade.log`}"`,
    'call :log waiting for pid %WAITPID%',
    ':wait',
    // tasklist|find under start /b + windowsHide — no visible console tabs.
    'tasklist /FI "PID eq %WAITPID%" 2>nul | find "%WAITPID%" >nul',
    'if not errorlevel 1 (',
    '  ping -n 2 127.0.0.1 >nul',
    '  goto wait',
    ')',
    'call :log replacing %TARGET% <- %STAGED%',
    'set /a ATTEMPT=0',
    ':retry',
    'set /a ATTEMPT+=1',
    `if exist ${target} move /Y ${target} ${targetOld} >>${log} 2>&1`,
    `move /Y ${staged} ${target} >>${log} 2>&1`,
    `if exist ${target} if not exist ${staged} goto moved`,
    'call :log move attempt %ATTEMPT% failed',
    'if %ATTEMPT% geq 40 goto fail',
    'ping -n 2 127.0.0.1 >nul',
    'goto retry',
    ':moved',
    `if exist ${targetOld} del /F /Q ${targetOld} >>${log} 2>&1`,
    'call :log move ok on attempt %ATTEMPT%',
  ];
  if (opts.startProxyAfter) {
    lines.push('call :log starting service');
    const serviceArgs = ['service', 'start', '-q'];
    if (opts.configPath) serviceArgs.push('--config', cmdQuote(opts.configPath));
    if (opts.host) serviceArgs.push('--host', cmdQuote(opts.host));
    if (typeof opts.port === 'number' && Number.isInteger(opts.port)) serviceArgs.push('--port', String(opts.port));
    // /b = same hidden console; do not open a new window.
    lines.push(`start "" /b ${target} ${serviceArgs.join(' ')} >>${log} 2>&1`);
  }
  if (opts.startTunnelAfter) {
    lines.push('call :log starting tunnel');
    const tunnelArgs = ['tunnel', 'start', '-q'];
    if (opts.configPath) tunnelArgs.push('--config', cmdQuote(opts.configPath));
    if (typeof opts.port === 'number' && Number.isInteger(opts.port))
      tunnelArgs.push('--proxy-port', String(opts.port));
    if (opts.tunnelMode === 'quick') tunnelArgs.push('--quick');
    lines.push(`start "" /b ${target} ${tunnelArgs.join(' ')} >>${log} 2>&1`);
  }
  lines.push('del /F /Q "%~f0" >nul 2>&1');
  lines.push('exit /b 0');
  lines.push(':fail');
  lines.push('call :log FAILED could not replace the installed binary');
  lines.push('exit /b 1');
  lines.push(':log');
  lines.push(`echo %DATE% %TIME% %* >>${log}`);
  lines.push('exit /b 0');
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Bootstrap that breaks out of Bun's Windows job object so the finish helper
 * outlives this process. Caller must **await** this command (via `run` with
 * {@link WINDOWS_UPGRADE_TRAMPOLINE_RUN}), then exit — do not use bare
 * `spawnDetached`+unref for PowerShell on Win32.
 *
 * Equivalent to: `cmd /c start "" /b cmd /d /c <helper.cmd>`
 */
export function windowsUpgradeFinishLaunch(helperPath: string): { command: string; args: string[] } {
  return {
    command: 'cmd.exe',
    args: ['/d', '/c', 'start', '', '/b', 'cmd.exe', '/d', '/c', helperPath],
  };
}

/** `run` options for {@link windowsUpgradeFinishLaunch} — pipes deadlock with `start /b`. */
export const WINDOWS_UPGRADE_TRAMPOLINE_RUN = { timeoutMs: 15_000, stdio: 'ignore' as const };

/** Spawn options so Win32 upgrade/service helpers never flash a visible console. */
export function windowsHiddenDetachedSpawnOptions(logFile?: string): {
  windowsHide: true;
  logFile?: string;
} {
  return logFile ? { windowsHide: true, logFile } : { windowsHide: true };
}

/** @returns `win32-deferred` when a hidden finish helper will complete the swap after exit. */
async function applyBinary(
  ctx: CliContext,
  assets: ReleaseAsset[],
  servicePlan?: UpgradeServicePlan,
): Promise<'done' | 'win32-deferred'> {
  const platform = ctx.runtime.system.platform;
  const arch = process.arch;
  const name = assetName(platform, arch);
  const asset = assets.find((item) => item.name === name);
  const sums = assets.find((item) => item.name === 'SHA256SUMS');
  if (!asset?.browser_download_url || !sums?.browser_download_url) {
    fail(`release is missing ${name} or SHA256SUMS`, ctx.opts);
  }
  const archiveBytes = await download(ctx, asset.browser_download_url);
  // No progress for SUMS — a second 100% bar looked like a duplicate of the archive download.
  const sumsText = new TextDecoder().decode(await download(ctx, sums.browser_download_url, { progress: false }));
  const expected = sumsText
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find((parts) => parts[1] === name)?.[0];
  if (!expected || expected !== sha256(archiveBytes)) fail(`checksum mismatch for ${name}`, ctx.opts);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-upgrade-'));
  const archive = path.join(dir, name);
  fs.writeFileSync(archive, archiveBytes);
  await extract(ctx, archive, dir);

  const destDir = path.dirname(process.execPath);
  const extracted = path.join(dir, binaryName(platform, arch));
  if (!fs.existsSync(extracted)) fail(`archive did not contain ${binaryName(platform, arch)}`, ctx.opts);
  const target = process.execPath;
  const staged = `${target}.new`;
  fs.copyFileSync(extracted, staged);
  if (platform !== 'win32') fs.chmodSync(staged, 0o755);
  // Stop only after download, checksum, extraction, and staging succeeded:
  // a network or checksum failure leaves the running services untouched.
  if (servicePlan && (servicePlan.proxy || servicePlan.tunnel)) {
    await reapOrphanRunners(ctx, servicePlan);
    await stopServicesForUpgrade(ctx, servicePlan);
  }
  if (platform === 'win32') {
    installWeb(ctx, path.join(dir, 'web'), destDir);
    const helper = path.join(os.tmpdir(), `ocproxy-finish-${process.pid}.cmd`);
    const startProxyAfter = Boolean(servicePlan?.proxy);
    const startTunnelAfter = Boolean(servicePlan?.tunnel);
    const logFile = path.join(destDir, 'upgrade.log');
    fs.writeFileSync(
      helper,
      buildWindowsUpgradeFinishScript({
        waitPid: process.pid,
        stagedPath: staged,
        targetPath: target,
        startProxyAfter,
        startTunnelAfter,
        configPath: ctx.configFile,
        host: servicePlan?.host,
        port: servicePlan?.port,
        tunnelMode: servicePlan?.tunnelMode,
        logPath: logFile,
      }),
      'utf8',
    );
    // Trampoline must be awaited so `start` has launched the helper before we exit.
    const launch = windowsUpgradeFinishLaunch(helper);
    await ctx.runtime.process.run(launch.command, launch.args, WINDOWS_UPGRADE_TRAMPOLINE_RUN);
    return 'win32-deferred';
  }
  const backup = `${target}.old`;
  try {
    if (fs.existsSync(target)) {
      fs.rmSync(backup, { force: true });
      fs.renameSync(target, backup);
    }
    try {
      fs.renameSync(staged, target);
    } catch (e) {
      if (fs.existsSync(backup) && !fs.existsSync(target)) fs.renameSync(backup, target);
      throw e;
    }
  } catch (e) {
    fail(`could not replace the installed binary: ${String((e as Error).message)}`, ctx.opts);
  }
  installWeb(ctx, path.join(dir, 'web'), destDir);
  fs.rmSync(dir, { recursive: true, force: true });
  return 'done';
}

/**
 * Rollback result of a binary swap for reporting.
 */
export interface BinaryRollback {
  restored: boolean;
  backupPath: string | null;
}

/**
 * Restore the previous binary from `<target>.old` after a failed start.
 * `restored: false` means there was no backup (nothing to undo) or the restore
 * itself failed — the caller reports accordingly.
 */
export function restoreBinaryBackup(targetPath: string): BinaryRollback {
  const backup = `${targetPath}.old`;
  if (!fs.existsSync(backup)) return { restored: false, backupPath: null };
  try {
    fs.rmSync(targetPath, { force: true });
    fs.renameSync(backup, targetPath);
    return { restored: true, backupPath: backup };
  } catch {
    return { restored: false, backupPath: backup };
  }
}

/**
 * Roll a failed post-swap service start back onto the previous binary.
 * Keeps the new binary in place when no backup exists (report-only path).
 */
export async function rollbackFailedUpgrade(
  ctx: CliContext,
  targetPath: string,
  newVersion: string,
  plan?: UpgradeServicePlan,
): Promise<never> {
  const restore = restoreBinaryBackup(targetPath);
  if (restore.restored) {
    // Best-effort restart of the service on the restored binary.
    const record = readService(ctx, 'proxy');
    const port = plan?.port ?? record?.port ?? 7410;
    const host = plan?.host ?? record?.host ?? '127.0.0.1';
    await withSilentCli(ctx, async () => {
      await startService(ctx, 'proxy', {
        entryArgs: ['__serve'],
        preferredPort: port,
        host,
        bindReason: plan?.bindReason,
        configFile: ctx.configFile,
        exactPort: true,
      }).catch(() => {});
    });
    fail(`updated to ${newVersion} failed to start; rolled back to the previous binary`, ctx.opts);
  }
  fail(
    `updated to ${newVersion} failed to start; no previous binary found to roll back (${targetPath}.old missing)`,
    ctx.opts,
  );
}

export async function upgradeCommand(ctx: CliContext): Promise<void> {
  if (ctx.opts.json) ctx.opts.jsonErrors = true;
  ctx.opts.json = false;
  const kind = installKind();
  const apply = ctx.flags.apply === true || ctx.flags.apply === 'true';

  if (kind === 'package') {
    const latest = await latestPackageVersion(ctx);
    if (!latest) {
      ok(`@zamdevio/ocproxy is not published on npm yet; running ${VERSION}`, ctx.opts);
      return;
    }
    if (!newer(latest, VERSION)) {
      ok(`up to date (${VERSION})`, ctx.opts);
      if (apply) await refreshAutostart(ctx);
      return;
    }
    if (!apply) {
      printUpdateOptions(ctx, latest);
      return;
    }
    await applyPackage(ctx, latest);
    await restartIfRunning(ctx);
    ok(`updated to ${latest}`, ctx.opts);
    return;
  }

  let release: ReleaseInfo = {};
  let lastError = '';
  let checked = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await ctx.runtime.network.fetch(RELEASES, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': `ocproxy/${VERSION}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 404) {
        ok(`no GitHub release is published yet; running ${VERSION}`, ctx.opts);
        return;
      }
      if (res.ok) {
        release = (await res.json()) as ReleaseInfo;
        checked = true;
        break;
      }
      lastError = `HTTP ${res.status}`;
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) {
      lastError = String((e as Error).message);
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
  if (!checked) fail(`could not check GitHub releases: ${lastError || 'network error'}`, ctx.opts);

  const tag = String(release.tag_name ?? '').replace(/^v/, '');
  const url = release.html_url ?? '';
  const update = tag ? newer(tag, VERSION) : false;

  if (!tag) {
    ok(`no releases found; running ${VERSION}`, ctx.opts);
    return;
  }
  if (!update) {
    ok(`up to date (${VERSION})`, ctx.opts);
    if (apply) await refreshAutostart(ctx);
    return;
  }
  if (!apply) {
    printUpdateOptions(ctx, tag, url || undefined);
    return;
  }

  // Source / workspace checkouts: refuse apply, hint how to build, then package-manager lines.
  if (kind === 'source') {
    printSourceApplyRefusal(ctx, tag, url || undefined);
  }
  // Stop first so Win32 can unlock the binary; start after swap (or via hidden finish helper).
  const plan = snapshotServicePlan(ctx);
  const applyResult = await applyBinary(ctx, release.assets ?? [], plan);
  if (applyResult === 'win32-deferred') {
    // Finish helper replaces the .exe after this process exits (cannot overwrite while locked).
    if (plan.proxy || plan.tunnel) {
      ok(formatUpgradeServiceStep('starting', true), ctx.opts);
    }
    ok(`update staged for ${tag}; binary swaps after this process exits`, ctx.opts);
    // Exit ASAP so the helper can unlock and replace the running image.
    process.exit(0);
  }
  await startServicesForUpgrade(ctx, plan, async () => {
    // The new binary is in place but will not boot — roll back (binary installs only).
    if (kind === 'binary' && plan.proxy) await rollbackFailedUpgrade(ctx, runningBinaryPath(), tag, plan);
  });
  ok(`updated to ${tag}`, ctx.opts);
}
