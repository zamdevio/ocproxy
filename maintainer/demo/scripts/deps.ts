import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEMO_DIR = path.resolve(import.meta.dirname, '..');
export const REPO_ROOT = path.resolve(DEMO_DIR, '..', '..');
export const WORK_DIR = path.join(DEMO_DIR, '.work');
export const VENV_DIR = path.join(WORK_DIR, '.venv');
export const OUT_DIR = path.join(DEMO_DIR, 'out');

export type CheckStatus = {
  id: string;
  label: string;
  ok: boolean;
  required: boolean;
  detail: string;
  fix?: string;
};

export function resolveCommand(name: string): string | undefined {
  const found = Bun.which(name);
  if (found) return found;
  if (process.platform === 'win32') {
    for (const ext of ['.cmd', '.exe', '.bat']) {
      const hit = Bun.which(`${name}${ext}`);
      if (hit) return hit;
    }
  }
  return undefined;
}

function quoteWin(arg: string): string {
  if (arg === '') return '""';
  if (!/[\s"&|<>^()%!]/.test(arg)) return arg;
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

export function spawnAny(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    encoding?: BufferEncoding;
    stdio?: 'pipe' | 'inherit' | 'ignore';
    timeout?: number;
  } = {},
): any {
  const resolved = resolveCommand(command) ?? command;
  const common = {
    cwd: options.cwd,
    env: options.env ?? process.env,
    encoding: options.encoding ?? 'utf8',
    stdio: options.stdio ?? 'pipe',
    windowsHide: true,
    timeout: options.timeout,
  };
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(resolved)) {
    const line = [resolved, ...args].map(quoteWin).join(' ');
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line], common);
  }
  return spawnSync(resolved, args, common);
}

function versionOf(command: string, args: string[] = ['--version']): string | undefined {
  const result = spawnAny(command, args, { timeout: 8000 });
  if (result.error || result.status !== 0) return undefined;
  return String(result.stdout || '')
    .trim()
    .split('\n')[0]
    ?.trim();
}

export function findChrome(): string | undefined {
  const explicit = process.env.CHROME_PATH || process.env.CHROME;
  if (explicit && fs.existsSync(explicit)) return explicit;
  const candidates =
    process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
          'google-chrome',
          'chromium',
        ]
      : process.platform === 'win32'
        ? [
            path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
            path.join(
              process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)',
              'Google\\Chrome\\Application\\chrome.exe',
            ),
            path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
            'chrome',
            'chromium',
          ]
        : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  for (const candidate of candidates) {
    if (path.isAbsolute(candidate)) {
      if (fs.existsSync(candidate)) return candidate;
      continue;
    }
    const found = Bun.which(candidate);
    if (found) return found;
  }
  return undefined;
}

export function requireChrome(): string {
  const chrome = findChrome();
  if (!chrome) {
    throw new Error(`Chrome/Chromium not found. Install it or set CHROME_PATH.\n${chromeInstallHint()}`);
  }
  return chrome;
}

export function findCuthol(): string | undefined {
  return resolveCommand('cuthol');
}

export function findUv(): string | undefined {
  const direct = resolveCommand('uv');
  if (direct) return direct;
  for (const candidate of [
    path.join(os.homedir(), '.local/bin', process.platform === 'win32' ? 'uv.exe' : 'uv'),
    path.join(os.homedir(), '.cargo/bin', process.platform === 'win32' ? 'uv.exe' : 'uv'),
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

export function findSystemPython(): string | undefined {
  for (const candidate of process.platform === 'win32' ? ['python', 'python3', 'py'] : ['python3', 'python']) {
    const found = Bun.which(candidate);
    if (found) return found;
  }
  return undefined;
}

/** Make freshly installed user tools visible to child processes. */
export function ensureToolPath(): void {
  const dirs: string[] = [];
  for (const tool of [findUv(), findCuthol()]) {
    if (tool) dirs.push(path.dirname(tool));
  }
  const current = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    if (!current.includes(dir)) current.unshift(dir);
  }
  process.env.PATH = current.join(path.delimiter);
}

export function venvPythonPath(): string {
  return process.platform === 'win32'
    ? path.join(VENV_DIR, 'Scripts', 'python.exe')
    : path.join(VENV_DIR, 'bin', 'python');
}

export function ttsExtensionDir(): string {
  const root = process.env.CUTHOL_HOME ? path.join(process.env.CUTHOL_HOME) : path.join(os.homedir(), '.cuthol');
  return path.join(root, 'extensions', 'tts-command');
}

export function findTtsExampleSource(): string | undefined {
  const cuthol = findCuthol();
  if (cuthol) {
    try {
      let dir = path.dirname(fs.realpathSync(cuthol));
      for (let depth = 0; depth < 8; depth += 1) {
        const candidate = path.join(dir, 'examples', 'extensions', 'tts-command');
        if (fs.existsSync(path.join(candidate, 'cuthol-extension.json'))) return candidate;
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    } catch {
      // Fall through to package-manager lookup.
    }
  }
  const npm = resolveCommand('npm');
  if (npm) {
    const root = spawnAny('npm', ['root', '-g'], { timeout: 8000 });
    if (root.status === 0) {
      const candidate = path.join(String(root.stdout).trim(), 'cuthol', 'examples', 'extensions', 'tts-command');
      if (fs.existsSync(path.join(candidate, 'cuthol-extension.json'))) return candidate;
    }
  }
  return undefined;
}

export function hasTtsExtension(): boolean {
  return fs.existsSync(path.join(ttsExtensionDir(), 'cuthol-extension.json'));
}

export function ensureTtsExtension(install: boolean): { ok: boolean; detail: string } {
  if (hasTtsExtension()) return { ok: true, detail: ttsExtensionDir() };
  const source = findTtsExampleSource();
  if (!source) {
    return {
      ok: false,
      detail: 'tts-command extension not installed and cuthol example files not found',
    };
  }
  if (!install) {
    return { ok: false, detail: `missing at ${ttsExtensionDir()} (source: ${source})` };
  }
  fs.mkdirSync(path.dirname(ttsExtensionDir()), { recursive: true });
  fs.cpSync(source, ttsExtensionDir(), { recursive: true });
  return { ok: hasTtsExtension(), detail: ttsExtensionDir() };
}

export function ensurePythonEnv(options: { install?: boolean; force?: boolean } = {}): {
  python: string;
  via: 'uv-venv' | 'system';
} {
  const uv = findUv();
  if (uv) {
    const python = venvPythonPath();
    if (!fs.existsSync(python) || options.force) {
      fs.mkdirSync(WORK_DIR, { recursive: true });
      if (fs.existsSync(VENV_DIR)) fs.rmSync(VENV_DIR, { recursive: true, force: true });
      const result = spawnAny(uv, ['venv', '--python', '3', VENV_DIR], { cwd: REPO_ROOT, stdio: 'pipe' });
      if (result.status !== 0 || !fs.existsSync(python)) {
        throw new Error(`uv venv failed:\n${result.stderr || result.stdout}`);
      }
    }
    return { python, via: 'uv-venv' };
  }
  const system = findSystemPython();
  if (!system) {
    throw new Error('Neither uv nor Python 3 was found. Install uv: https://docs.astral.sh/uv/');
  }
  return { python: system, via: 'system' };
}

export function chromeInstallHint(): string {
  if (process.platform === 'darwin') return 'Install: brew install --cask google-chrome (or set CHROME_PATH)';
  if (process.platform === 'win32') {
    return 'Install: winget install --id Google.Chrome -e (or set CHROME_PATH)';
  }
  return 'Install Google Chrome or Chromium (or set CHROME_PATH). Example: sudo apt-get install -y chromium-browser';
}

export function ffmpegInstallHint(): string {
  if (process.platform === 'darwin') return 'Install: brew install ffmpeg';
  if (process.platform === 'win32') return 'Install: winget install --id Gyan.FFmpeg -e   (or choco install ffmpeg -y)';
  return 'Install: sudo apt-get install -y ffmpeg   (or your distro package manager)';
}

export function getChecks(options: { skipChrome?: boolean } = {}): CheckStatus[] {
  const pnpm = resolveCommand('pnpm');
  const bun = resolveCommand('bun') ?? (process.versions.bun ? process.execPath : undefined);
  const cuthol = findCuthol();
  const uv = findUv();
  const python = findSystemPython();
  const ffmpeg = resolveCommand('ffmpeg');
  const ffprobe = resolveCommand('ffprobe');
  const chrome = findChrome();
  const tts = ensureTtsExtension(false);

  const checks: CheckStatus[] = [
    {
      id: 'bun',
      label: 'bun runtime',
      ok: Boolean(bun),
      required: true,
      detail: bun ? `bun ${Bun.version}` : 'not found',
      fix: 'Install: curl -fsSL https://bun.sh/install | bash',
    },
    {
      id: 'pnpm',
      label: 'pnpm',
      ok: Boolean(pnpm),
      required: true,
      detail: pnpm ? versionOf('pnpm') || pnpm : 'not found',
      fix: 'Install: npm install -g pnpm',
    },
    {
      id: 'repo-deps',
      label: 'repo dependencies',
      ok: fs.existsSync(path.join(REPO_ROOT, 'node_modules')),
      required: true,
      detail: fs.existsSync(path.join(REPO_ROOT, 'node_modules')) ? 'node_modules present' : 'missing node_modules',
      fix: 'Run: pnpm install',
    },
    {
      id: 'cuthol',
      label: 'cuthol CLI',
      ok: Boolean(cuthol),
      required: true,
      detail: cuthol ? versionOf('cuthol') || cuthol : 'not found',
      fix: 'Install: npm install -g cuthol',
    },
    {
      id: 'tts-extension',
      label: 'Cuthol tts-command extension',
      ok: tts.ok,
      required: true,
      detail: tts.detail,
      fix: 'Run setup with --yes to copy it from the installed cuthol examples',
    },
    {
      id: 'python',
      label: 'Python generation env',
      ok: Boolean(uv || python),
      required: true,
      detail: uv
        ? versionOf(uv) || uv
        : python
          ? `${python} (uv not found; fallback system Python)`
          : 'no uv or Python 3 found',
      fix: 'Install uv: curl -LsSf https://astral.sh/uv/install.sh | sh (Windows: irm https://astral.sh/uv/install.ps1 | iex)',
    },
    {
      id: 'ffmpeg',
      label: 'ffmpeg / ffprobe',
      ok: Boolean(ffmpeg && ffprobe),
      required: true,
      detail:
        ffmpeg && ffprobe
          ? (versionOf('ffmpeg', ['-version']) || 'found').split(' ').slice(0, 3).join(' ')
          : 'missing ffmpeg or ffprobe',
      fix: ffmpegInstallHint(),
    },
  ];

  if (!options.skipChrome) {
    checks.push({
      id: 'chrome',
      label: 'Chrome / Chromium',
      ok: Boolean(chrome),
      required: true,
      detail: chrome || 'not found',
      fix: chromeInstallHint(),
    });
  }
  return checks;
}
