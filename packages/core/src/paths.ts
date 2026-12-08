import { homedir } from 'node:os';
import path from 'node:path';

export function dataDir(override?: string): string {
  if (override) return path.resolve(override);
  const xdg = process.env.XDG_DATA_HOME;
  if (xdg) return path.join(xdg, 'ocproxy');
  return path.join(homedir(), '.local', 'share', 'ocproxy');
}

export function configDir(override?: string): string {
  if (override) return path.resolve(override);
  const xdg = process.env.XDG_CONFIG_HOME;
  if (xdg) return path.join(xdg, 'ocproxy');
  return path.join(homedir(), '.config', 'ocproxy');
}

export function rootDir(): string {
  // Resolved from package location; override via OC_PROXY_ROOT.
  if (process.env.OC_PROXY_ROOT) return path.resolve(process.env.OC_PROXY_ROOT);
  return process.cwd();
}
