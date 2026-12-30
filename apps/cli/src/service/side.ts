import fs from 'node:fs';

export type OcproxySide = 'win32' | 'wsl1' | 'wsl2' | 'linux' | 'darwin';

export interface SideProbe {
  ocproxy: boolean;
  side: OcproxySide | null;
}

export interface SideEnv {
  platform?: string;
  env?: Record<string, string | undefined>;
  kernel?: string;
  hasWslInterop?: boolean;
}

const SIDES = new Set<OcproxySide>(['win32', 'wsl1', 'wsl2', 'linux', 'darwin']);

function readKernel(): string {
  try {
    return fs.readFileSync('/proc/sys/kernel/osrelease', 'utf8');
  } catch {
    try {
      return fs.readFileSync('/proc/version', 'utf8');
    } catch {
      return '';
    }
  }
}

function hasWslInterop(): boolean {
  try {
    return fs.existsSync('/proc/sys/fs/binfmt_misc/WSLInterop');
  } catch {
    return false;
  }
}

export function detectOcproxySide(input: SideEnv = {}): OcproxySide {
  const platform = input.platform ?? process.platform;
  if (platform === 'win32') return 'win32';
  if (platform === 'darwin') return 'darwin';
  const env = input.env ?? process.env;
  const kernel = (input.kernel ?? (platform === 'linux' ? readKernel() : '')).toLowerCase();
  const wsl =
    Boolean(env.WSL_DISTRO_NAME) ||
    Boolean(env.WSL_INTEROP) ||
    (input.hasWslInterop ?? (platform === 'linux' ? hasWslInterop() : false)) ||
    kernel.includes('microsoft');
  if (wsl) return kernel.includes('microsoft-standard') || kernel.includes('wsl2') ? 'wsl2' : 'wsl1';
  return 'linux';
}

export function sideLabel(side: OcproxySide | null): string {
  if (side === 'wsl1' || side === 'wsl2') return 'WSL';
  if (side === 'win32') return 'Windows';
  if (side === 'darwin') return 'macOS';
  if (side === 'linux') return 'Linux';
  return 'unknown';
}

export function isWsl(side: OcproxySide): boolean {
  return side === 'wsl1' || side === 'wsl2';
}

export function otherSide(self: OcproxySide, occupant: OcproxySide | null): 'WSL' | 'Windows' | null {
  if (!occupant) return null;
  if (self === 'win32' && isWsl(occupant)) return 'WSL';
  if (isWsl(self) && occupant === 'win32') return 'Windows';
  return null;
}

export function parseSideHeader(value: string | null): OcproxySide | null {
  if (!value) return null;
  return SIDES.has(value as OcproxySide) ? (value as OcproxySide) : null;
}

export function identifyOcproxyHealth(body: unknown, headers: Headers): SideProbe | null {
  const marked = headers.get('x-ocproxy') === '1';
  const side = parseSideHeader(headers.get('x-ocproxy-side'));
  const exactOk =
    !!body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    Object.keys(body as object).length === 1 &&
    (body as { ok?: unknown }).ok === true;
  if (!marked && !exactOk) return null;
  return { ocproxy: true, side };
}

export async function probeOcproxyHealth(
  fetchFn: (input: string, init?: { signal?: AbortSignal }) => Promise<Response>,
  host: string,
  port: number,
): Promise<SideProbe | null> {
  const probeHost = host === '0.0.0.0' || host === '::' || host === '[::]' ? '127.0.0.1' : host;
  const hostPart = probeHost.includes(':') && !probeHost.startsWith('[') ? `[${probeHost}]` : probeHost;
  try {
    const res = await fetchFn(`http://${hostPart}:${port}/health`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return identifyOcproxyHealth(body, res.headers);
  } catch {
    return null;
  }
}

export function conflictLead(port: number, self: OcproxySide, probe: SideProbe | null): string | null {
  if (!probe?.ocproxy) return null;
  const other = otherSide(self, probe.side);
  if (other) return `another ocproxy is using port ${port} from ${other}`;
  return `another ocproxy is using port ${port}`;
}

export function doctorPortDetail(port: number, free: boolean, self: OcproxySide, probe: SideProbe | null): string {
  if (free) return `${port} free`;
  if (probe?.ocproxy) {
    const other = otherSide(self, probe.side);
    if (other) return `${port} in use by ocproxy on ${other}`;
    if (probe.side) return `${port} in use by ocproxy on ${sideLabel(probe.side)}`;
    return `${port} in use by ocproxy`;
  }
  return `${port} in use`;
}

export function healthHeaders(side: OcproxySide = detectOcproxySide()): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-ocproxy': '1',
    'x-ocproxy-side': side,
  };
}
