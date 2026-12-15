import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VERSION } from '@ocproxy/core';
import { refreshAutostart } from '../autostart';
import { fail, ok, print } from '../output';
import { isRunning, readService, startService, stopServiceQuiet } from '../services';
import { style } from '../style';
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

function newer(latest: string, current: string): boolean {
  const a = latest.split('.').map((part) => Number(part) || 0);
  const b = current.split('.').map((part) => Number(part) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left !== right) return left > right;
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
};

/** One clean status line for upgrade service stop/start (no subcommand dump). */
export function formatUpgradeServiceStep(phase: 'stopping' | 'starting', succeeded: boolean): string {
  return succeeded ? `${phase} service: ok` : `${phase} service: failed`;
}

function snapshotServicePlan(ctx: CliContext): UpgradeServicePlan {
  const record = readService(ctx, 'proxy');
  const tunnel = readService(ctx, 'cloudflared');
  return {
    proxy: isRunning(ctx, record),
    tunnel: isRunning(ctx, tunnel),
    host: record?.host ?? '127.0.0.1',
    port: record?.port ?? 7410,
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

/** Start supervised services without leaking `service start` tables. */
export async function startServicesForUpgrade(ctx: CliContext, plan: UpgradeServicePlan): Promise<void> {
  if (!plan.proxy && !plan.tunnel) return;
  try {
    await withSilentCli(ctx, async () => {
      if (plan.proxy) {
        await startService(ctx, 'proxy', {
          entryArgs: ['__serve'],
          preferredPort: plan.port,
          host: plan.host,
          configFile: ctx.configFile,
          exactPort: true,
        });
      }
      if (plan.tunnel) {
        await startService(ctx, 'cloudflared', {
          entryArgs: [],
          preferredPort: plan.port,
          host: '127.0.0.1',
          command: { exec: 'cloudflared', args: ['tunnel', '--url', `http://127.0.0.1:${plan.port}`] },
        });
      }
      await refreshAutostart(ctx);
    });
    ok(formatUpgradeServiceStep('starting', true), ctx.opts);
  } catch (e) {
    ok(formatUpgradeServiceStep('starting', false), ctx.opts);
    fail(`could not start the service: ${String((e as Error).message)}`, ctx.opts);
  }
}

async function restartIfRunning(ctx: CliContext): Promise<void> {
  const plan = snapshotServicePlan(ctx);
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

function psSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * PowerShell finish helper for Win32 self-replace.
 * Avoids cmd.exe + `find`/`timeout` (those flash visible console tabs titled
 * like `find "PID"` even when the parent asked for CREATE_NO_WINDOW).
 */
export function buildWindowsUpgradeFinishScript(opts: {
  waitPid: number;
  stagedPath: string;
  targetPath: string;
  /** Restart supervised proxy after the swap (quiet; no interactive console). */
  startProxyAfter?: boolean;
  /** Optional log path (defaults next to the target as upgrade.log). */
  logPath?: string;
}): string {
  const staged = psSingleQuote(opts.stagedPath);
  const target = psSingleQuote(opts.targetPath);
  const logPath = psSingleQuote(opts.logPath ?? `${opts.targetPath}.upgrade.log`);
  const lines = [
    // Do not swallow move failures — previous SilentlyContinue left installs on the old binary.
    `$log = ${logPath}`,
    'function Write-UpgradeLog([string]$Message) {',
    '  try { Add-Content -LiteralPath $log -Value ("{0} {1}" -f (Get-Date -Format o), $Message) } catch {}',
    '}',
    `Write-UpgradeLog ('waiting for pid {0}' -f ${opts.waitPid})`,
    `while (Get-Process -Id ${opts.waitPid} -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 400 }`,
    `Write-UpgradeLog ('replacing {0} <- {1}' -f ${target}, ${staged})`,
    '$moved = $false',
    'for ($i = 0; $i -lt 40; $i++) {',
    '  try {',
    `    if (Test-Path -LiteralPath ${target}) {`,
    `      Move-Item -LiteralPath ${target} -Destination (${target} + '.old') -Force -ErrorAction Stop`,
    '    }',
    `    Move-Item -LiteralPath ${staged} -Destination ${target} -Force -ErrorAction Stop`,
    `    Remove-Item -LiteralPath (${target} + '.old') -Force -ErrorAction SilentlyContinue`,
    '    $moved = $true',
    `    Write-UpgradeLog ('move ok on attempt {0}' -f ($i + 1))`,
    '    break',
    '  } catch {',
    `    Write-UpgradeLog ('move attempt {0}: {1}' -f ($i + 1), $_.Exception.Message)`,
    '    Start-Sleep -Milliseconds 500',
    '  }',
    '}',
    `if (-not $moved -or -not (Test-Path -LiteralPath ${target}) -or (Test-Path -LiteralPath ${staged})) {`,
    "  Write-UpgradeLog 'FAILED: could not replace the installed binary'",
    '  exit 1',
    '}',
  ];
  if (opts.startProxyAfter) {
    lines.push(`Write-UpgradeLog 'starting service'`);
    lines.push(`Start-Process -FilePath ${target} -ArgumentList @('service','start','-q') -WindowStyle Hidden`);
  }
  lines.push('Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue');
  lines.push('exit 0');
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * How to launch the Win32 finish helper with no visible console.
 * Outer powershell only starts an independent Hidden child via Start-Process,
 * then exits — so the finish script is not tied to this CLI process tree.
 */
export function windowsUpgradeFinishLaunch(helperPath: string): { command: string; args: string[] } {
  const fileArg = helperPath.replace(/'/g, "''");
  return {
    command: 'powershell.exe',
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-WindowStyle',
      'Hidden',
      '-Command',
      `Start-Process -FilePath powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','${fileArg}')`,
    ],
  };
}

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
  if (platform === 'win32') {
    installWeb(ctx, path.join(dir, 'web'), destDir);
    const helper = path.join(os.tmpdir(), `ocproxy-finish-${process.pid}.ps1`);
    const startProxyAfter = Boolean(servicePlan?.proxy);
    const logFile = path.join(destDir, 'upgrade.log');
    fs.writeFileSync(
      helper,
      buildWindowsUpgradeFinishScript({
        waitPid: process.pid,
        stagedPath: staged,
        targetPath: target,
        startProxyAfter,
        logPath: logFile,
      }),
    );
    // Start-Process detaches from this process tree so the finish helper survives exit.
    const launch = windowsUpgradeFinishLaunch(helper);
    ctx.runtime.process.spawnDetached(launch.command, launch.args, {
      ...windowsHiddenDetachedSpawnOptions(logFile),
    });
    return 'win32-deferred';
  }
  try {
    fs.renameSync(staged, target);
  } catch {
    const backup = `${target}.old`;
    try {
      fs.renameSync(target, backup);
      fs.renameSync(staged, target);
      fs.rmSync(backup, { force: true });
    } catch (e) {
      fail(`could not replace the installed binary: ${String((e as Error).message)}`, ctx.opts);
    }
  }
  installWeb(ctx, path.join(dir, 'web'), destDir);
  fs.rmSync(dir, { recursive: true, force: true });
  return 'done';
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
  await stopServicesForUpgrade(ctx, plan);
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
  await startServicesForUpgrade(ctx, plan);
  ok(`updated to ${tag}`, ctx.opts);
}
