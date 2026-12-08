import { spawnSync } from 'node:child_process';

export function cloudflaredVersion(): string | null {
  const r = spawnSync('cloudflared', ['--version'], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  return (r.stdout || '').trim() || null;
}

export function cloudflaredAvailable(): boolean {
  return cloudflaredVersion() !== null;
}
