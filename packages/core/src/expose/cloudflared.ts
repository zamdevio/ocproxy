import type { RuntimeProcessPort } from '../runtime/contracts';

export async function cloudflaredVersion(proc: RuntimeProcessPort): Promise<string | null> {
  const result = await proc.run('cloudflared', ['--version'], { timeoutMs: 5000 });
  if (result.exitCode !== 0) return null;
  return result.stdout.trim() || null;
}

export async function cloudflaredAvailable(proc: RuntimeProcessPort): Promise<boolean> {
  return (await cloudflaredVersion(proc)) !== null;
}
