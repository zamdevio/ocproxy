#!/usr/bin/env bun
import {
  type CheckStatus,
  chromeInstallHint,
  ensurePythonEnv,
  ensureToolPath,
  ensureTtsExtension,
  ffmpegInstallHint,
  findUv,
  getChecks,
  resolveCommand,
  spawnAny,
} from './deps.ts';

const HELP = `ocproxy demo setup

Checks the tools needed by maintainer/demo and, with --yes, installs what it
can safely install automatically.

Usage:
  bash maintainer/demo/setup.sh [options]
  powershell -ExecutionPolicy Bypass -File maintainer/demo/setup.ps1 [options]
  bun maintainer/demo/scripts/setup.ts [options]

Options:
  -y, --yes       Install missing dependencies without prompting
  --check         Check only (default); never modifies the machine
  --force         Re-run pnpm install and recreate the Python venv
  --skip-chrome   Do not require Chrome (for capture-less checks)
  -h, --help      Show this help

What --yes can install:
  - repo dependencies      pnpm install
  - missing pnpm           npm/bun global install
  - missing cuthol CLI     npm/bun/pnpm global install
  - tts-command extension  copied from the installed cuthol examples
  - missing uv             official uv installer (Python fallback allowed)
  - missing ffmpeg         brew / winget / choco / apt-get when available
  - missing Chrome         brew / winget / apt-get when available
  - Python venv            uv venv at maintainer/demo/.work/.venv

Examples:
  bash maintainer/demo/setup.sh
  bash maintainer/demo/setup.sh --yes
  bun maintainer/demo/scripts/rebuild.ts --yes

Environment:
  CHROME_PATH     Override the Chrome/Chromium executable
  CUTHOL_HOME     Override ~/.cuthol (where extensions live)
`;

function parseArgs(argv: string[]) {
  const out = { yes: false, force: false, skipChrome: false, check: true, help: false };
  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') out.help = true;
    else if (arg === '-y' || arg === '--yes') {
      out.yes = true;
      out.check = false;
    } else if (arg === '--check') out.check = true;
    else if (arg === '--force') {
      out.force = true;
      out.yes = true;
      out.check = false;
    } else if (arg === '--skip-chrome') out.skipChrome = true;
    else {
      console.error(`Unknown option: ${arg}\nRun with --help for usage.`);
      process.exit(2);
    }
  }
  return out;
}

function printChecks(checks: CheckStatus[]) {
  for (const check of checks) {
    const mark = check.ok ? 'ok     ' : 'MISSING';
    console.log(`  ${mark}  ${check.label}: ${check.detail}`);
    if (!check.ok && check.fix) console.log(`           fix: ${check.fix}`);
  }
}

function runInstall(label: string, command: string, args: string[], cwd?: string): boolean {
  const resolved = resolveCommand(command);
  if (!resolved) {
    console.log(`  skip ${label}: ${command} not found`);
    return false;
  }
  console.log(`  installing ${label}: ${command} ${args.join(' ')}`);
  const result = spawnAny(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) {
    console.log(`  ${label} failed (exit ${result.status ?? 'unknown'})`);
    return false;
  }
  return true;
}

function installGlobal(pkg: string, fallbackHint: string): boolean {
  for (const [manager, args] of [
    ['npm', ['install', '-g', pkg]],
    ['bun', ['add', '-g', pkg]],
    ['pnpm', ['add', '-g', pkg]],
  ] as Array<[string, string[]]>) {
    if (resolveCommand(manager)) return runInstall(pkg, manager, args);
  }
  console.log(`  cannot auto-install ${pkg}. ${fallbackHint}`);
  return false;
}

function installUv(): boolean {
  if (findUv()) return true;
  if (process.platform === 'win32') {
    if (resolveCommand('powershell')) {
      return runInstall('uv', 'powershell', [
        '-NoProfile',
        '-ExecutionPolicy',
        'ByPass',
        '-Command',
        'irm https://astral.sh/uv/install.ps1 | iex',
      ]);
    }
    return false;
  }
  if (!resolveCommand('bash') || !resolveCommand('curl')) return false;
  return runInstall('uv', 'bash', ['-c', 'curl -LsSf https://astral.sh/uv/install.sh | sh']);
}

function installSystemTool(name: 'ffmpeg' | 'chrome'): boolean {
  if (process.platform === 'darwin') {
    if (!resolveCommand('brew')) return false;
    return name === 'ffmpeg'
      ? runInstall('ffmpeg', 'brew', ['install', 'ffmpeg'])
      : runInstall('Chrome', 'brew', ['install', '--cask', 'google-chrome']);
  }
  if (process.platform === 'win32') {
    if (resolveCommand('winget')) {
      return name === 'ffmpeg'
        ? runInstall('ffmpeg', 'winget', [
            'install',
            '--id',
            'Gyan.FFmpeg',
            '-e',
            '--accept-source-agreements',
            '--accept-package-agreements',
          ])
        : runInstall('Chrome', 'winget', [
            'install',
            '--id',
            'Google.Chrome',
            '-e',
            '--accept-source-agreements',
            '--accept-package-agreements',
          ]);
    }
    if (name === 'ffmpeg' && resolveCommand('choco')) return runInstall('ffmpeg', 'choco', ['install', 'ffmpeg', '-y']);
    return false;
  }
  if (!resolveCommand('apt-get')) return false;
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  if (!isRoot) {
    const sudo = spawnAny('sudo', ['-n', 'true'], { timeout: 5000 });
    if (sudo.status !== 0) return false;
  }
  const prefix = isRoot ? [] : ['sudo', '-n'];
  const result = spawnAny(
    prefix[0] || 'apt-get',
    [...(prefix.length > 0 ? [prefix[1]] : []), 'install', '-y', name === 'ffmpeg' ? 'ffmpeg' : 'chromium-browser'],
    { stdio: 'inherit' },
  );
  return result.status === 0;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return;
  }

  ensureToolPath();
  console.log(`ocproxy demo ${opts.check ? 'dependency check' : 'setup'}`);
  let checks = getChecks({ skipChrome: opts.skipChrome });
  printChecks(checks);

  if (opts.check) {
    const missing = checks.filter((c) => c.required && !c.ok);
    if (missing.length === 0) {
      console.log('All demo dependencies are available.');
      return;
    }
    console.log(`\n${missing.length} dependency step(s) missing. Re-run with --yes to install automatically:`);
    console.log('  bash maintainer/demo/setup.sh --yes');
    console.log('  bun maintainer/demo/scripts/rebuild.ts --yes');
    process.exit(1);
  }

  console.log('\nchecking demo dependencies…');
  const need = (id: string) => checks.some((c) => c.id === id && !c.ok);

  if (need('pnpm')) {
    installGlobal('pnpm', 'Install pnpm: npm install -g pnpm');
  }
  if (need('repo-deps') || opts.force) {
    runInstall('repo dependencies', 'pnpm', ['install']);
  }
  if (need('cuthol')) {
    installGlobal('cuthol', 'Install cuthol: npm install -g cuthol');
  }
  if (need('tts-extension')) {
    const result = ensureTtsExtension(true);
    console.log(`  tts-command extension: ${result.detail}`);
  }
  if (need('python')) {
    if (!installUv()) console.log('  uv auto-install unavailable; falling back to system Python if present');
    const uvNow = findUv();
    if (!uvNow) console.log('  uv was not installed; Python fallback will be used');
  }
  if (need('ffmpeg')) {
    if (!installSystemTool('ffmpeg')) console.log(`  could not auto-install ffmpeg. ${ffmpegInstallHint()}`);
  }
  if (need('chrome') && !opts.skipChrome) {
    if (!installSystemTool('chrome')) console.log(`  could not auto-install Chrome. ${chromeInstallHint()}`);
  }

  ensureToolPath();
  checks = getChecks({ skipChrome: opts.skipChrome });
  console.log('\nupdated status:');
  printChecks(checks);

  if (checks.some((c) => c.id === 'python' && c.ok)) {
    try {
      const python = ensurePythonEnv({ install: true, force: opts.force });
      console.log(`  Python generation env: ${python.python} (${python.via})`);
    } catch (err) {
      console.log(`  Python generation env failed: ${String(err)}`);
    }
  }

  const missing = checks.filter((c) => c.required && !c.ok);
  if (missing.length > 0) {
    console.error(`\nSetup incomplete: ${missing.map((c) => c.label).join(', ')} still missing.`);
    process.exit(1);
  }
  console.log('\nDemo setup complete.');
}

await main();
