/**
 * Surface classification shared by the dashboard outer gate and capability
 * tiers. `local` means loopback control; every other request maps to a public
 * surface class (tailnet, cloudflared/tunnel, or other outside host).
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const FORWARDING_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip'];

export type RemoteSurface = 'tailscale' | 'cloudflared' | 'outside';

export function requestHost(req: Request): string {
  const raw = (req.headers.get('host') ?? '').trim().toLowerCase();
  if (raw) {
    if (raw.startsWith('[')) {
      const end = raw.indexOf(']');
      return end >= 0 ? raw.slice(0, end + 1) : raw;
    }
    return raw.split(':')[0] ?? '';
  }
  try {
    return new URL(req.url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function peerAddress(req: Request): string {
  return req.headers.get('x-ocproxy-peer') ?? 'local';
}

export function isLoopbackPeer(req: Request): boolean {
  const peer = peerAddress(req);
  return peer === 'local' || peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
}

export function hasForwardingHeader(req: Request): boolean {
  return FORWARDING_HEADERS.some((name) => Boolean(req.headers.get(name)));
}

export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host);
}

/** Public tunnel or tailscale HTTPS surface. The local hop is plain HTTP. */
export function isPublicSurface(req: Request): boolean {
  const host = requestHost(req);
  if (host.endsWith('.trycloudflare.com') || host.endsWith('.ts.net')) return true;
  if (hasForwardingHeader(req)) return true;
  return isLoopbackPeer(req) && !isLocalHost(host) && host.length > 0;
}

export function isTailscaleAddress(value: string): boolean {
  const ip = value
    .replace(/^\[|\]$/g, '')
    .replace(/^::ffff:/, '')
    .toLowerCase();
  if (ip.startsWith('fd7a:115c:a1e0:')) return true;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  return parts[0] === 100 && (parts[1] ?? 0) >= 64 && (parts[1] ?? 0) <= 127;
}

/** Which remote surface a request arrived on, if it is not the local dashboard. */
export function remoteSurface(req: Request): RemoteSurface | null {
  const host = requestHost(req);
  const peer = peerAddress(req);
  if (host.endsWith('.ts.net') || isTailscaleAddress(host) || isTailscaleAddress(peer)) return 'tailscale';
  if (host.endsWith('.trycloudflare.com')) return 'cloudflared';
  if (isPublicSurface(req)) return 'cloudflared';
  if (!isLoopbackPeer(req)) return isTailscaleAddress(peer) ? 'tailscale' : 'outside';
  return null;
}
