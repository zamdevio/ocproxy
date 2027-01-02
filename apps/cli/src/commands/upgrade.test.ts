import { describe, expect, test } from 'bun:test';
import path from 'node:path';
import {
  SOURCE_APPLY_REFUSAL,
  SOURCE_BUILD_HINT,
  WINDOWS_UPGRADE_TRAMPOLINE_RUN,
  buildUpgradeDownloadProgressWrite,
  buildWindowsUpgradeFinishScript,
  formatUpdateAvailableHeader,
  formatUpdateOptionLine,
  formatUpgradeDownloadProgress,
  formatUpgradeServiceStep,
  installKindFromArgv,
  orphanOwnerPids,
  packageApplyAttempts,
  packageInstallSpec,
  packageManagerInstallCommand,
  recommendedUpgradeMethod,
  restoreBinaryBackup,
  windowsHiddenDetachedSpawnOptions,
  windowsUpgradeFinishLaunch,
} from './upgrade';

function stripAnsi(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: test helper
  return value.replace(/\x1b\[[0-9;]*m/g, '');
}

describe('installKindFromArgv', () => {
  test('classifies workspace apps/cli src as source', () => {
    expect(installKindFromArgv('/home/amf/Tools/ocproxy/apps/cli/src/index.ts')).toBe('source');
    expect(installKindFromArgv('C:\\Tools\\ocproxy\\apps\\cli\\src\\index.ts')).toBe('source');
  });

  test('classifies workspace apps/cli dist as source (not package)', () => {
    // Running dist from the monorepo used to look like a package install (.js) and
    // let --apply download/swap while PATH still pointed at an older global install.
    expect(installKindFromArgv('/home/amf/Tools/ocproxy/apps/cli/dist/cli.js')).toBe('source');
  });

  test('classifies global / node_modules package entry as package', () => {
    expect(
      installKindFromArgv('/home/amf/.local/share/pnpm/global/v11/node_modules/@zamdevio/ocproxy/dist/cli.js'),
    ).toBe('package');
  });

  test('classifies compiled release binary as binary', () => {
    expect(installKindFromArgv('/home/amf/.local/bin/ocproxy')).toBe('binary');
    expect(installKindFromArgv('C:\\Users\\me\\AppData\\Local\\ocproxy\\ocproxy.exe')).toBe('binary');
  });
});

describe('source apply refusal', () => {
  test('refusal message tells the user apply is for installed binaries only', () => {
    expect(SOURCE_APPLY_REFUSAL).toContain('built from source');
    expect(SOURCE_APPLY_REFUSAL).toContain('installed binaries');
    expect(SOURCE_APPLY_REFUSAL.toLowerCase()).not.toContain('download');
  });

  test('prints a from-source build instruction before package-manager lines', () => {
    expect(SOURCE_BUILD_HINT).toContain('from source');
    expect(SOURCE_BUILD_HINT).toMatch(/git pull/);
    expect(SOURCE_BUILD_HINT).toMatch(/pnpm (install && )?cli:build|pnpm cli:build/);
    // Order in printSourceApplyRefusal: refusal → SOURCE_BUILD_HINT → package lines.
    expect(SOURCE_BUILD_HINT.startsWith('  ')).toBe(true);
  });

  test('source kind is the apply block signal', () => {
    const kind = installKindFromArgv(path.join('repo', 'apps', 'cli', 'src', 'index.ts'));
    expect(kind).toBe('source');
    // Command path: printSourceApplyRefusal(...) — no applyBinary / download.
    expect(kind === 'source').toBe(true);
  });
});

describe('upgrade service status lines', () => {
  test('formats quiet stop/start lines without subcommand dump', () => {
    expect(formatUpgradeServiceStep('stopping', true)).toBe('stopping service: ok');
    expect(formatUpgradeServiceStep('starting', false)).toBe('starting service: failed');
  });
});

describe('recommended upgrade method', () => {
  test('binary recommends apply; source recommends nothing', () => {
    expect(recommendedUpgradeMethod('binary')).toBe('apply');
    expect(recommendedUpgradeMethod('source')).toBeNull();
  });

  test('package recommends the owning package manager, not apply', () => {
    expect(
      recommendedUpgradeMethod(
        'package',
        '/home/amf/.local/share/pnpm/global/v11/node_modules/@zamdevio/ocproxy/dist/cli.js',
      ),
    ).toBe('pnpm');
    expect(
      recommendedUpgradeMethod('package', '/home/amf/.bun/install/global/node_modules/@zamdevio/ocproxy/dist/cli.js'),
    ).toBe('bun');
    expect(recommendedUpgradeMethod('package', '/usr/lib/node_modules/@zamdevio/ocproxy/dist/cli.js')).toBe('npm');
    // Never tell a package install that GitHub --apply is the recommended path.
    expect(
      recommendedUpgradeMethod(
        'package',
        '/home/amf/.local/share/pnpm/global/v11/node_modules/@zamdevio/ocproxy/dist/cli.js',
      ),
    ).not.toBe('apply');
  });

  test('update lines mark only the recommended method and keep plain text readable', () => {
    expect(stripAnsi(formatUpdateAvailableHeader('0.3.5', '0.3.6'))).toBe('update available: 0.3.5 -> 0.3.6');
    expect(
      stripAnsi(formatUpdateOptionLine('pnpm', packageManagerInstallCommand('pnpm', '0.3.6').display, 'pnpm', 'pnpm')),
    ).toContain('(recommended)');
    expect(stripAnsi(formatUpdateOptionLine('apply', 'ocproxy upgrade --apply', 'apply', 'pnpm'))).not.toContain(
      '(recommended)',
    );
  });

  test('package install lines pin the exact version — never @latest', () => {
    expect(packageInstallSpec('0.3.7')).toBe('@zamdevio/ocproxy@0.3.7');
    expect(packageManagerInstallCommand('pnpm', '0.3.7').display).toBe('pnpm add -g @zamdevio/ocproxy@0.3.7');
    expect(packageManagerInstallCommand('npm', '0.3.7').display).toBe('npm i -g @zamdevio/ocproxy@0.3.7');
    expect(packageManagerInstallCommand('bun', '0.3.7').display).toBe('bun add -g @zamdevio/ocproxy@0.3.7');
    expect(packageManagerInstallCommand('pnpm', '0.3.7').display.toLowerCase()).not.toContain('@latest');
  });

  test('package apply prefers the owning package manager first', () => {
    const pnpmFirst = packageApplyAttempts(
      '0.3.7',
      '/home/amf/.local/share/pnpm/global/v11/node_modules/@zamdevio/ocproxy/dist/cli.js',
    );
    expect(pnpmFirst[0]?.command).toBe('pnpm');
    expect(pnpmFirst[0]?.args).toEqual(['add', '-g', '@zamdevio/ocproxy@0.3.7']);
    const bunFirst = packageApplyAttempts(
      '0.3.7',
      '/home/amf/.bun/install/global/node_modules/@zamdevio/ocproxy/dist/cli.js',
    );
    expect(bunFirst[0]?.command).toBe('bun');
  });
});

describe('upgrade download progress', () => {
  test('renders a determinate bar when total size is known', () => {
    expect(formatUpgradeDownloadProgress(50, 100)).toBe(`download [${'#'.repeat(12)}${'-'.repeat(12)}] 50%`);
    expect(formatUpgradeDownloadProgress(100, 100)).toContain('100%');
  });

  test('falls back to KiB when Content-Length is missing', () => {
    expect(formatUpgradeDownloadProgress(2048, null)).toBe('download 2 KiB');
  });

  test('end-of-download frame replaces in place once — no duplicated 100% on the same line', () => {
    const mid = buildUpgradeDownloadProgressWrite(99, 100, { final: false, prefix: '[ocproxy] [ok]' });
    const end = buildUpgradeDownloadProgressWrite(100, 100, { final: true, prefix: '[ocproxy] [ok]' });
    expect(mid.startsWith('\r')).toBe(true);
    expect(mid.includes('\n')).toBe(false);
    expect(end.startsWith('\r')).toBe(true);
    expect(end.endsWith('\n')).toBe(true);
    // Exactly one progress body in the final frame (old bug appended a second copy without \\r).
    expect(end.split('100%').length - 1).toBe(1);
    expect(end.split('[ocproxy] [ok]').length - 1).toBe(1);
    expect(end).toContain('\x1b[K');
  });
});

describe('windows upgrade apply (hidden consoles)', () => {
  test('detached spawn options always request windowsHide (CREATE_NO_WINDOW)', () => {
    expect(windowsHiddenDetachedSpawnOptions()).toEqual({ windowsHide: true });
    expect(windowsHiddenDetachedSpawnOptions('C:\\ocproxy\\upgrade.log')).toEqual({
      windowsHide: true,
      logFile: 'C:\\ocproxy\\upgrade.log',
    });
  });

  test('finish helper is a quiet .cmd with retries — launched via start /b trampoline', () => {
    const script = buildWindowsUpgradeFinishScript({
      waitPid: 4242,
      stagedPath: 'C:\\ocproxy\\ocproxy.exe.new',
      targetPath: 'C:\\ocproxy\\ocproxy.exe',
      startProxyAfter: true,
      logPath: 'C:\\ocproxy\\upgrade.log',
    });
    expect(script.startsWith('@echo off')).toBe(true);
    expect(script).toContain('set "WAITPID=4242"');
    expect(script).toContain('tasklist /FI "PID eq %WAITPID%"');
    expect(script).toContain('move /Y "C:\\ocproxy\\ocproxy.exe.new" "C:\\ocproxy\\ocproxy.exe"');
    expect(script).toContain('.old');
    expect(script).toContain('set /a ATTEMPT+=1');
    expect(script).toContain('if %ATTEMPT% geq 40 goto fail');
    expect(script).toContain('start "" /b "C:\\ocproxy\\ocproxy.exe" service start -q');
    expect(script.toLowerCase()).not.toContain('powershell');
    // No interactive pause / Terminate batch job prompts.
    expect(script.toLowerCase()).not.toContain('pause');
    expect(script.toLowerCase()).not.toContain('timeout');

    const launch = windowsUpgradeFinishLaunch('C:\\Temp\\ocproxy-finish.cmd');
    expect(launch.command).toBe('cmd.exe');
    expect(launch.args).toEqual(['/d', '/c', 'start', '', '/b', 'cmd.exe', '/d', '/c', 'C:\\Temp\\ocproxy-finish.cmd']);
    // Pipes + start /b = deadlock (helper waits for CLI; CLI waits for run). Must ignore stdio.
    expect(WINDOWS_UPGRADE_TRAMPOLINE_RUN.stdio).toBe('ignore');
  });

  test('finish helper preserves proxy bind/config flags and restarts the tunnel', () => {
    const script = buildWindowsUpgradeFinishScript({
      waitPid: 9,
      stagedPath: 'C:\\ocproxy\\ocproxy.exe.new',
      targetPath: 'C:\\ocproxy\\ocproxy.exe',
      startProxyAfter: true,
      startTunnelAfter: true,
      configPath: 'C:\\Users\\me\\.config\\ocproxy\\config.json',
      host: '127.0.0.1',
      port: 7444,
      tunnelMode: 'named',
      logPath: 'C:\\ocproxy\\upgrade.log',
    });
    expect(script).toContain(
      'service start -q --config "C:\\Users\\me\\.config\\ocproxy\\config.json" --host "127.0.0.1" --port 7444',
    );
    expect(script).toContain(
      'tunnel start -q --config "C:\\Users\\me\\.config\\ocproxy\\config.json" --proxy-port 7444',
    );
    expect(script).not.toContain(
      'tunnel start -q --config "C:\\Users\\me\\.config\\ocproxy\\config.json" --proxy-port 7444 --quick',
    );
  });

  test('finish script without restart still deletes itself after the move', () => {
    const script = buildWindowsUpgradeFinishScript({
      waitPid: 7,
      stagedPath: 'a.exe.new',
      targetPath: 'a.exe',
    });
    expect(script).not.toContain('service start');
    expect(script).toContain('del /F /Q "%~f0"');
  });
});

describe('orphanOwnerPids', () => {
  const owners = [
    { pid: 100, command: 'ocproxy __serve', ocproxy: true },
    { pid: 200, command: 'nginx', ocproxy: false },
    { pid: 300, command: 'bun apps/cli/dist/cli.js __serve', ocproxy: true },
    { pid: 400, command: 'ocproxy __serve (tracked)', ocproxy: true },
  ];

  test('flags ocproxy owners that are neither tracked nor self', () => {
    expect(orphanOwnerPids(owners, 400, 999)).toEqual([100, 300]);
  });

  test('skips non-ocproxy holders entirely', () => {
    expect(orphanOwnerPids([{ pid: 200, command: 'nginx', ocproxy: false }], null, 999)).toEqual([]);
  });

  test('never flags the tracked pid or the running process itself', () => {
    // tracked 400 + self 300 → only the unmanaged 100 is an orphan
    expect(orphanOwnerPids(owners, 400, 300)).toEqual([100]);
  });

  test('handles a missing tracked record (self only)', () => {
    expect(orphanOwnerPids(owners, null, 100)).toEqual([300, 400]);
  });
});

describe('restoreBinaryBackup', () => {
  test('reports no backup when the .old file is absent', () => {
    const missing = `/tmp/ocproxy-no-backup-${Date.now()}`;
    const result = restoreBinaryBackup(missing);
    expect(result.restored).toBe(false);
    expect(result.backupPath).toBeNull();
  });
});
