export function isSystemdAvailable(): boolean {
  return process.platform === 'linux';
}

export function serviceManager(): 'systemd' | 'none' {
  if (process.platform === 'linux') return 'systemd';
  return 'none';
}
