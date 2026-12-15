import { describe, expect, test } from 'bun:test';
import path from 'node:path';
import {
  SOURCE_APPLY_REFUSAL,
  SOURCE_BUILD_HINT,
  buildUpgradeDownloadProgressWrite,
  buildWindowsUpgradeFinishScript,
  formatUpgradeDownloadProgress,
  formatUpgradeServiceStep,
  installKindFromArgv,
  recommendedUpgradeMethod,
  windowsHiddenDetachedSpawnOptions,
} from './upgrade';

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
  test('marks apply for binary and package; none for source', () => {
    expect(recommendedUpgradeMethod('binary')).toBe('apply');
    expect(recommendedUpgradeMethod('package')).toBe('apply');
    expect(recommendedUpgradeMethod('source')).toBeNull();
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

  test('finish script waits, moves quietly, exits, and never leaves a stuck window', () => {
    const script = buildWindowsUpgradeFinishScript({
      waitPid: 4242,
      stagedPath: 'C:\\ocproxy\\ocproxy.exe.new',
      targetPath: 'C:\\ocproxy\\ocproxy.exe',
      startProxyAfter: true,
    });
    expect(script).toContain('tasklist /FI "PID eq 4242"');
    expect(script).toContain('move /y "C:\\ocproxy\\ocproxy.exe.new" "C:\\ocproxy\\ocproxy.exe" >nul 2>&1');
    expect(script).toContain('start "" /b "C:\\ocproxy\\ocproxy.exe" service start -q');
    expect(script).toContain('exit /b 0');
    // Minimize fallback if launched without CREATE_NO_WINDOW, then re-enter as __run.
    expect(script).toContain('start "ocproxy-upgrade" /min cmd.exe /d /c "%~f0" __run');
    // No bare interactive start that would leave a visible console open.
    expect(script).not.toMatch(/\bstart\s+"[^"]*"\s+"[^"]+"\s*$/m);
  });

  test('finish script without restart still closes itself after the move', () => {
    const script = buildWindowsUpgradeFinishScript({
      waitPid: 7,
      stagedPath: 'a.exe.new',
      targetPath: 'a.exe',
    });
    expect(script).not.toContain('service start');
    expect(script).toContain('exit /b 0');
    expect(script).toContain('del "%~f0"');
  });
});
