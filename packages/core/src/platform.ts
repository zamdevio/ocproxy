import type { RuntimeSystemPort } from './runtime/contracts';

export function isSystemdAvailable(system: RuntimeSystemPort): boolean {
  return system.platform === 'linux';
}

export function serviceManager(system: RuntimeSystemPort): 'systemd' | 'none' {
  return system.platform === 'linux' ? 'systemd' : 'none';
}
