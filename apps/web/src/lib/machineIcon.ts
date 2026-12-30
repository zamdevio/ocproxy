export type MachineIconKey =
  | 'ubuntu'
  | 'debian'
  | 'fedora'
  | 'arch'
  | 'alpine'
  | 'opensuse'
  | 'linuxmint'
  | 'pop'
  | 'manjaro'
  | 'rocky'
  | 'centos'
  | 'rhel'
  | 'kali'
  | 'nixos'
  | 'linux'
  | 'windows'
  | 'macos'
  | 'android'
  | 'ios'
  | 'unknown';

const DISTRO_ICONS = new Set<MachineIconKey>([
  'ubuntu',
  'debian',
  'fedora',
  'arch',
  'alpine',
  'opensuse',
  'linuxmint',
  'pop',
  'manjaro',
  'rocky',
  'centos',
  'rhel',
  'kali',
  'nixos',
]);

export function machineIconKey(os?: { family?: string | null; distro?: string | null } | null): MachineIconKey {
  const family = os?.family ?? null;
  if (family === 'windows' || family === 'macos' || family === 'android' || family === 'ios') return family;
  if (family === 'linux') {
    const distro = os?.distro ?? '';
    if (DISTRO_ICONS.has(distro as MachineIconKey)) return distro as MachineIconKey;
    return 'linux';
  }
  return 'unknown';
}
