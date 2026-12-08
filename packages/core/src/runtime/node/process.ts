import { spawn } from 'node:child_process';
import type { RuntimeProcessPort } from '../contracts';

export const nodeProcessRuntime: RuntimeProcessPort = {
  run(command, args, options) {
    return new Promise((resolve) => {
      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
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
};
