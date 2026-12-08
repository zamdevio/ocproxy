import type { RuntimeProcessPort } from '../contracts';

export const bunProcessRuntime: RuntimeProcessPort = {
  async run(command, args, options) {
    const proc = Bun.spawn([command, ...args], {
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: options?.timeoutMs,
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { exitCode, stdout, stderr };
  },
};
