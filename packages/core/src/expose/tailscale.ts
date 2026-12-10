import type { RuntimeProcessPort } from '../runtime/contracts';

export async function tailscaleIp(proc: RuntimeProcessPort): Promise<string | null> {
  const result = await proc.run('tailscale', ['ip', '-4'], { timeoutMs: 5000 });
  if (result.exitCode !== 0) return null;
  const ip = result.stdout.trim().split(/\s+/)[0];
  return ip || null;
}

export async function tailscaleAvailable(proc: RuntimeProcessPort): Promise<boolean> {
  return (await tailscaleIp(proc)) !== null;
}

export async function tailscaleStatus(proc: RuntimeProcessPort): Promise<string | null> {
  const result = await proc.run('tailscale', ['status', '--json'], { timeoutMs: 5000 });
  if (result.exitCode !== 0) return null;
  return result.stdout.trim() || null;
}
