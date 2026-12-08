import { spawnSync } from 'node:child_process';

export function tailscaleIp(): string | null {
  try {
    const r = spawnSync('tailscale', ['ip', '-4'], { encoding: 'utf8' });
    if (r.status !== 0) return null;
    const ip = (r.stdout || '').trim().split(/\s+/)[0];
    return ip || null;
  } catch {
    return null;
  }
}

export function tailscaleAvailable(): boolean {
  return tailscaleIp() !== null;
}
