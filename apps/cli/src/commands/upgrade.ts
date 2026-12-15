import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VERSION } from '@ocproxy/core';
import { refreshAutostart } from '../autostart';
import { fail, ok, print } from '../output';
import { isRunning, readService, startService, stopService } from '../services';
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

function installKind(): 'binary' | 'package' | 'source' {
  const script = process.argv[1] ?? '';
  if (script.includes(`${path.sep}apps${path.sep}cli${path.sep}src${path.sep}`) || script.endsWith('index.ts')) {
    return 'source';
  }
  if (script.endsWith('.js')) return 'package';
  return 'binary';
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

async function download(ctx: CliContext, url: string): Promise<Uint8Array> {
  const res = await ctx.runtime.network.fetch(url, {
    headers: { 'user-agent': `ocproxy/${VERSION}` },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) fail(`download failed (HTTP ${res.status})`, ctx.opts);
  return new Uint8Array(await res.arrayBuffer());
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

async function restartIfRunning(ctx: CliContext): Promise<void> {
  const record = readService(ctx, 'proxy');
  const running = isRunning(ctx, record);
  const host = record?.host ?? '127.0.0.1';
  const port = record?.port ?? 7410;
  const tunnel = readService(ctx, 'cloudflared');
  const tunnelWasRunning = isRunning(ctx, tunnel);
  const tunnelPort = port;
  if (running) await stopService(ctx, 'proxy');
  if (tunnelWasRunning) await stopService(ctx, 'cloudflared');
  if (running) {
    await startService(ctx, 'proxy', {
      entryArgs: ['__serve'],
      preferredPort: port,
      host,
      configFile: ctx.configFile,
      exactPort: true,
    });
  }
  if (tunnelWasRunning) {
    await startService(ctx, 'cloudflared', {
      entryArgs: [],
      preferredPort: tunnelPort,
      host: '127.0.0.1',
      command: { exec: 'cloudflared', args: ['tunnel', '--url', `http://127.0.0.1:${tunnelPort}`] },
    });
  }
  await refreshAutostart(ctx);
  if (running) ok('service restarted on the updated install', ctx.opts);
}

async function applyPackage(ctx: CliContext): Promise<void> {
  const attempts: Array<[string, string[]]> = [
    ['pnpm', ['add', '-g', '@zamdevio/ocproxy@latest']],
    ['bun', ['add', '-g', '@zamdevio/ocproxy@latest']],
    ['npm', ['install', '-g', '@zamdevio/ocproxy@latest']],
  ];
  const failures: string[] = [];
  for (const [command, args] of attempts) {
    const result = await ctx.runtime.process.run(command, args, { timeoutMs: 120_000 });
    if (result.exitCode === 0) return;
    const detail = result.stderr.trim().split('\n').filter(Boolean).at(-1);
    failures.push(detail ? `${command}: ${detail}` : `${command} exited ${result.exitCode}`);
  }
  fail(`could not install @zamdevio/ocproxy@latest (${failures.join('; ')})`, ctx.opts);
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

async function applyBinary(ctx: CliContext, assets: ReleaseAsset[]): Promise<void> {
  const platform = ctx.runtime.system.platform;
  const arch = process.arch;
  const name = assetName(platform, arch);
  const asset = assets.find((item) => item.name === name);
  const sums = assets.find((item) => item.name === 'SHA256SUMS');
  if (!asset?.browser_download_url || !sums?.browser_download_url) {
    fail(`release is missing ${name} or SHA256SUMS`, ctx.opts);
  }
  const archiveBytes = await download(ctx, asset.browser_download_url);
  const sumsText = new TextDecoder().decode(await download(ctx, sums.browser_download_url));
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
    const helper = path.join(os.tmpdir(), `ocproxy-finish-${process.pid}.cmd`);
    fs.writeFileSync(
      helper,
      `@echo off\r\n:wait\r\ntasklist /FI "PID eq ${process.pid}" | find "${process.pid}" >nul && (timeout /t 1 /nobreak >nul & goto wait)\r\nmove /y "${staged}" "${target}"\r\n`,
    );
    ctx.runtime.process.spawnDetached('cmd.exe', ['/c', helper], { logFile: path.join(destDir, 'upgrade.log') });
    ok('windows will replace the binary after this command exits; then run ocproxy service start', ctx.opts);
    return;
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
      print(`update available: ${VERSION} -> ${latest}`, ctx.opts);
      print('  apply: ocproxy upgrade --apply', ctx.opts);
      print('  pnpm:  pnpm add -g @zamdevio/ocproxy@latest', ctx.opts);
      print('  npm:   npm i -g @zamdevio/ocproxy@latest', ctx.opts);
      print('  bun:   bun add -g @zamdevio/ocproxy@latest', ctx.opts);
      return;
    }
    await applyPackage(ctx);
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
    print(`update available: ${VERSION} -> ${tag}`, ctx.opts);
    print('  apply: ocproxy upgrade --apply', ctx.opts);
    print('  pnpm:  pnpm add -g @zamdevio/ocproxy@latest', ctx.opts);
    print('  npm:   npm i -g @zamdevio/ocproxy@latest', ctx.opts);
    print('  bun:   bun add -g @zamdevio/ocproxy@latest', ctx.opts);
    if (url) print(`  release: ${url}`, ctx.opts);
    return;
  }

  if (kind === 'source') {
    fail('this is a source checkout; pull, run pnpm cli:build, then ocproxy service restart', ctx.opts);
  }
  await applyBinary(ctx, release.assets ?? []);
  await restartIfRunning(ctx);
  ok(`updated to ${tag}`, ctx.opts);
}
