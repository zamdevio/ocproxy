import { expect, test } from 'bun:test';
import path from 'node:path';

const script = path.join(import.meta.dir, 'build.ts');

async function runHelp(flag: string): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(['bun', script, flag], { stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

for (const flag of ['-h', '--help']) {
  test(`build ${flag} explains the script and --no-web without building`, async () => {
    const result = await runHelp(flag);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Usage:');
    expect(result.stdout).toContain('--no-web');
    expect(result.stdout).toContain('apps/web/dist');
    expect(result.stdout).not.toContain('building web');
    expect(result.stderr).toBe('');
  });
}
