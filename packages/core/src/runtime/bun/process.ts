import { closeSync, openSync } from 'node:fs';
import type { RuntimeProcessPort } from '../contracts';

export const bunProcessRuntime: RuntimeProcessPort = {
  async run(command, args, options) {
    try {
      const ignore = options?.stdio === 'ignore';
      const proc = Bun.spawn([command, ...args], {
        stdin: 'ignore',
        stdout: ignore ? 'ignore' : 'pipe',
        stderr: ignore ? 'ignore' : 'pipe',
        timeout: options?.timeoutMs,
        windowsHide: true,
      });
      if (ignore) {
        const exitCode = await proc.exited;
        return { exitCode, stdout: '', stderr: '' };
      }
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      return { exitCode, stdout, stderr };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { exitCode: 127, stdout: '', stderr: message };
    }
  },
  async runInherit(command, args) {
    const proc = Bun.spawn([command, ...args], { stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' });
    return await proc.exited;
  },
  spawnDetached(command, args, options = {}) {
    const logFd = options.logFile ? openSync(options.logFile, 'a') : 'ignore';
    // windowsHide → CREATE_NO_WINDOW on Win32 so upgrade/service helpers never flash a console.
    const proc = Bun.spawn([command, ...args], {
      cwd: options.cwd,
      stdin: 'ignore',
      stdout: logFd,
      stderr: logFd,
      detached: true,
      windowsHide: options.windowsHide !== false,
    });
    proc.unref();
    if (typeof logFd === 'number') {
      try {
        closeSync(logFd);
      } catch {
        /* parent copy already closed */
      }
    }
    return proc.pid;
  },
  kill(pid, signal = 'SIGTERM') {
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  },
  isAlive(pid) {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  },
};
