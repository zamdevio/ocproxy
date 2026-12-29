import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VERSION } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

function hasAssets(ctx: CliContext, dir: string): boolean {
  const index = ctx.runtime.path.join(dir, 'index.html');
  if (ctx.runtime.fs.statKind(index) !== 'file') return false;
  const theme = ctx.runtime.path.join(dir, 'theme.js');
  const assets = ctx.runtime.path.join(dir, 'assets');
  return ctx.runtime.fs.statKind(theme) === 'file' || ctx.runtime.fs.statKind(assets) === 'directory';
}

export function findWebDir(ctx: CliContext): string | null {
  const execDir = ctx.runtime.path.dirname(ctx.runtime.system.execPath);
  const script = ctx.runtime.system.argv[1] ?? '';
  const packaged = script.endsWith('.js') || script.endsWith('.ts');
  const candidates: string[] = [];
  const custom = ctx.runtime.system.env('OCPROXY_WEB_DIR');
  if (custom) candidates.push(ctx.runtime.path.resolve(custom));
  const sidecar = ctx.runtime.path.join(execDir, 'ocproxy.webdir');
  if (ctx.runtime.fs.statKind(sidecar) === 'file') {
    const recorded = ctx.runtime.fs.readText(sidecar).trim();
    if (recorded) candidates.push(recorded);
  }
  const bundled = [
    ctx.runtime.path.resolve(import.meta.dir, '..', 'dist', 'web'),
    ctx.runtime.path.resolve(import.meta.dir, '..', '..', '..', 'web', 'dist'),
    ctx.runtime.path.join(ctx.runtime.system.cwd(), 'apps', 'web', 'dist'),
    ctx.runtime.path.resolve(import.meta.dir, 'web'),
  ];
  if (packaged) {
    candidates.push(ctx.runtime.path.resolve(ctx.runtime.path.dirname(script), 'web'));
    candidates.push(...bundled);
  }
  candidates.push(ctx.runtime.path.join(ctx.paths.data, 'web'));
  candidates.push(ctx.runtime.path.resolve(execDir, 'web'));
  if (!packaged) candidates.push(...bundled);
  for (const candidate of candidates) {
    if (hasAssets(ctx, candidate)) return candidate;
  }
  return null;
}

export function webInstallDir(ctx: CliContext): string {
  const custom = ctx.runtime.system.env('OCPROXY_WEB_DIR');
  if (custom) return ctx.runtime.path.resolve(custom);
  const sidecar = ctx.runtime.path.join(ctx.runtime.path.dirname(ctx.runtime.system.execPath), 'ocproxy.webdir');
  if (ctx.runtime.fs.statKind(sidecar) === 'file') {
    const recorded = ctx.runtime.fs.readText(sidecar).trim();
    if (recorded) return recorded;
  }
  return ctx.runtime.path.join(ctx.paths.data, 'web');
}

function localSource(ctx: CliContext): string | null {
  const script = ctx.runtime.system.argv[1] ?? '';
  const candidates = [
    script.endsWith('.js') || script.endsWith('.ts')
      ? ctx.runtime.path.resolve(ctx.runtime.path.dirname(script), 'web')
      : '',
    ctx.runtime.path.resolve(import.meta.dir, '..', 'dist', 'web'),
    ctx.runtime.path.resolve(import.meta.dir, 'web'),
    ctx.runtime.path.join(ctx.runtime.system.cwd(), 'apps', 'cli', 'dist', 'web'),
    ctx.runtime.path.join(ctx.runtime.system.cwd(), 'apps', 'web', 'dist'),
    ctx.runtime.path.resolve(ctx.runtime.path.dirname(ctx.runtime.system.execPath), 'web'),
  ].filter(Boolean);
  const dest = webInstallDir(ctx);
  for (const candidate of candidates) {
    if (candidate !== dest && hasAssets(ctx, candidate)) return candidate;
  }
  return null;
}

function copyWeb(source: string, dest: string): void {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(source, dest, { recursive: true });
}

function assetName(platform: string, arch: string): string {
  const cpu = arch === 'arm64' ? 'arm64' : 'x64';
  if (platform === 'win32') return 'ocproxy-windows-x64.zip';
  if (platform === 'darwin') return `ocproxy-darwin-${cpu}.tar.gz`;
  return `ocproxy-linux-${cpu}.tar.gz`;
}

async function download(ctx: CliContext, url: string): Promise<Uint8Array> {
  const res = await ctx.runtime.network.fetch(url, {
    headers: { 'user-agent': `ocproxy/${VERSION}` },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) fail(`could not download dashboard files (HTTP ${res.status})`, ctx.opts);
  return new Uint8Array(await res.arrayBuffer());
}

async function extract(ctx: CliContext, archive: string, dest: string): Promise<void> {
  const tar = await ctx.runtime.process.run('tar', ['-xf', archive, '-C', dest], { timeoutMs: 30_000 });
  if (tar.exitCode === 0) return;
  const unzip = await ctx.runtime.process.run('unzip', ['-o', archive, '-d', dest], { timeoutMs: 30_000 });
  if (unzip.exitCode !== 0) fail('could not extract the dashboard files (need tar or unzip)', ctx.opts);
}

async function downloadWeb(ctx: CliContext): Promise<string> {
  const name = assetName(ctx.runtime.system.platform, process.arch);
  const base = `https://github.com/zamdevio/ocproxy/releases/download/v${VERSION}`;
  const archiveBytes = await download(ctx, `${base}/${name}`);
  const sumsText = new TextDecoder().decode(await download(ctx, `${base}/SHA256SUMS`));
  const expected = sumsText
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find((parts) => parts[1] === name)?.[0];
  const actual = createHash('sha256').update(archiveBytes).digest('hex');
  if (!expected || expected !== actual) fail(`checksum mismatch for ${name}`, ctx.opts);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-web-'));
  const archive = path.join(dir, name);
  fs.writeFileSync(archive, archiveBytes);
  await extract(ctx, archive, dir);
  const web = path.join(dir, 'web');
  if (!fs.existsSync(path.join(web, 'index.html'))) {
    fs.rmSync(dir, { recursive: true, force: true });
    fail('the release archive is missing the dashboard files', ctx.opts);
  }
  return web;
}

export async function installWebAssets(ctx: CliContext): Promise<string> {
  const dest = webInstallDir(ctx);
  const local = localSource(ctx);
  if (local) {
    copyWeb(local, dest);
  } else {
    const extracted = await downloadWeb(ctx);
    copyWeb(extracted, dest);
    fs.rmSync(path.dirname(extracted), { recursive: true, force: true });
  }
  if (!hasAssets(ctx, dest)) fail(`dashboard files are still missing from ${dest}`, ctx.opts);
  const script = ctx.runtime.system.argv[1] ?? '';
  if (!script.endsWith('.js') && !script.endsWith('.ts')) {
    const sidecar = ctx.runtime.path.join(ctx.runtime.path.dirname(ctx.runtime.system.execPath), 'ocproxy.webdir');
    try {
      fs.writeFileSync(sidecar, `${dest}\n`);
    } catch {
      // The data directory is still the default lookup path.
    }
  }
  return dest;
}

export async function ensureWebAssets(ctx: CliContext): Promise<string> {
  const found = findWebDir(ctx);
  if (found) return found;
  const restored = localSource(ctx);
  if (restored) {
    const dest = await installWebAssets(ctx);
    if (findWebDir(ctx)) return dest;
  }
  fail('dashboard files are missing. Reinstall them with: ocproxy pair assets --install', ctx.opts);
  return '';
}

export async function pairAssetsCommand(ctx: CliContext): Promise<void> {
  const install = ctx.flags.install === true || ctx.flags.install === 'true';
  if (install) {
    const dest = await installWebAssets(ctx);
    if (ctx.opts.json) {
      print({ path: dest, ready: true, installed: true }, ctx.opts);
      return;
    }
    ok(`dashboard files installed in ${dest}`, ctx.opts);
    return;
  }
  const found = findWebDir(ctx);
  const dest = found ?? webInstallDir(ctx);
  if (ctx.opts.json) {
    print({ path: dest, ready: Boolean(found), installed: false }, ctx.opts);
    return;
  }
  if (found) {
    print(`dashboard files are in ${found}`, ctx.opts);
    return;
  }
  fail(`dashboard files are missing from ${dest}. Reinstall them with: ocproxy pair assets --install`, ctx.opts);
}
