import fs from 'node:fs';

export type HostFamily = 'windows' | 'macos' | 'linux' | 'android' | 'ios';

export interface HostOs {
  family: HostFamily | null;
  distro: string | null;
  label: string;
}

export interface HostOsProbe {
  platform?: string;
  env?: Record<string, string | undefined>;
  osRelease?: string;
  hasIsh?: boolean;
}

const KNOWN_DISTROS = new Set([
  'ubuntu',
  'debian',
  'fedora',
  'arch',
  'alpine',
  'opensuse',
  'opensuse-leap',
  'opensuse-tumbleweed',
  'linuxmint',
  'pop',
  'manjaro',
  'rocky',
  'centos',
  'rhel',
  'kali',
  'nixos',
]);

function readOsRelease(): string {
  try {
    return fs.readFileSync('/etc/os-release', 'utf8');
  } catch {
    return '';
  }
}

function detectIsh(): boolean {
  try {
    return fs.existsSync('/ish') || fs.existsSync('/proc/ish');
  } catch {
    return false;
  }
}

function parseOsRelease(text: string): { id: string; like: string[] } {
  const fields = new Map<string, string>();
  for (const line of text.split('\n')) {
    const cut = line.indexOf('=');
    if (cut <= 0) continue;
    fields.set(
      line.slice(0, cut).toLowerCase(),
      line
        .slice(cut + 1)
        .replace(/^"|"$/g, '')
        .toLowerCase(),
    );
  }
  return {
    id: fields.get('id') ?? '',
    like: (fields.get('id_like') ?? '').split(/\s+/).filter(Boolean),
  };
}

function knownDistro(id: string, like: string[]): string | null {
  if (KNOWN_DISTROS.has(id)) return id === 'opensuse-leap' || id === 'opensuse-tumbleweed' ? 'opensuse' : id;
  for (const item of like) {
    if (KNOWN_DISTROS.has(item)) return item === 'opensuse-leap' || item === 'opensuse-tumbleweed' ? 'opensuse' : item;
  }
  return null;
}

const DISTRO_LABELS: Record<string, string> = {
  ubuntu: 'Ubuntu',
  debian: 'Debian',
  fedora: 'Fedora',
  arch: 'Arch',
  alpine: 'Alpine',
  opensuse: 'openSUSE',
  linuxmint: 'Linux Mint',
  pop: 'Pop!_OS',
  manjaro: 'Manjaro',
  rocky: 'Rocky Linux',
  centos: 'CentOS',
  rhel: 'RHEL',
  kali: 'Kali',
  nixos: 'NixOS',
};

function labelFor(family: HostFamily | null, distro: string | null): string {
  if (family === 'windows') return 'Windows';
  if (family === 'macos') return 'macOS';
  if (family === 'android') return 'Android';
  if (family === 'ios') return 'iOS';
  if (family === 'linux') return distro ? (DISTRO_LABELS[distro] ?? distro) : 'Linux';
  return 'Unknown';
}

/** Host OS for the dashboard profile icon. Health stays `{ ok: true }` and does not use this. */
export function detectHostOs(input: HostOsProbe = {}): HostOs {
  const platform = input.platform ?? process.platform;
  const env = input.env ?? process.env;
  if (platform === 'win32') return { family: 'windows', distro: null, label: labelFor('windows', null) };
  if (platform === 'darwin') return { family: 'macos', distro: null, label: labelFor('macos', null) };

  const prefix = env.PREFIX ?? '';
  const android =
    Boolean(env.TERMUX_VERSION) ||
    Boolean(env.ANDROID_ROOT) ||
    Boolean(env.ANDROID_DATA) ||
    prefix.includes('com.termux');
  if (android) return { family: 'android', distro: null, label: labelFor('android', null) };

  const ish = input.hasIsh ?? detectIsh();
  if (platform === 'ios' || Boolean(env.ISH) || ish) {
    return { family: 'ios', distro: null, label: labelFor('ios', null) };
  }

  if (platform === 'linux') {
    const parsed = parseOsRelease(input.osRelease ?? readOsRelease());
    const distro = knownDistro(parsed.id, parsed.like);
    return { family: 'linux', distro, label: labelFor('linux', distro) };
  }

  return { family: null, distro: null, label: labelFor(null, null) };
}
