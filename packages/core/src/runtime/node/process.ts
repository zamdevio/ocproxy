import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import type { RuntimeProcessPort } from '../contracts';

export const nodeProcessRuntime: RuntimeProcessPort = {
  run(command, args, options) {
    return new Promise((resolve) => {
      const ignore = options?.stdio === 'ignore';
      const child = spawn(command, args, {
        stdio: ignore ? ['ignore', 'ignore', 'ignore'] : ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stdout = '';
      let stderr = '';
      if (!ignore) {
        child.stdout?.on('data', (chunk: Buffer) => {
          stdout += chunk.toString();
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          stderr += chunk.toString();
        });
      }
      const timer = options?.timeoutMs
        ? setTimeout(() => {
            child.kill('SIGKILL');
          }, options.timeoutMs)
        : null;
      child.on('error', (error: Error) => {
        if (timer) clearTimeout(timer);
        resolve({ exitCode: 127, stdout, stderr: error.message });
      });
      child.on('close', (code: number | null) => {
        if (timer) clearTimeout(timer);
        resolve({ exitCode: code ?? 1, stdout, stderr });
      });
    });
  },
  runInherit(command, args) {
    return new Promise((resolve) => {
      const child = spawn(command, args, { stdio: 'inherit' });
      child.on('exit', (code) => resolve(code ?? 1));
      child.on('error', () => resolve(1));
    });
  },
  spawnDetached(command, args, options = {}) {
    const logFd = options.logFile ? openSync(options.logFile, 'a') : 'ignore';
    // windowsHide → CREATE_NO_WINDOW on Win32 so upgrade/service helpers never flash a console.
    const child = spawn(command, args, {
      cwd: options.cwd,
      stdio: ['ignore', logFd, logFd],
      detached: true,
      windowsHide: options.windowsHide !== false,
    });
    child.unref();
    if (typeof logFd === 'number') {
      try {
        closeSync(logFd);
      } catch {
        /* parent copy already closed */
      }
    }
    return child.pid ?? 0;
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
