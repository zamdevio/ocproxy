const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const FORWARDING_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip'];

function requestHost(req: Request): string {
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

function isLoopbackPeer(req: Request): boolean {
  const peer = req.headers.get('x-ocproxy-peer') ?? 'local';
  return peer === 'local' || peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
}

function hasForwardingHeader(req: Request): boolean {
  return FORWARDING_HEADERS.some((name) => Boolean(req.headers.get(name)));
}

/** Loopback peer, a local Host, and no forwarding headers. */
export function isLocalControl(req: Request): boolean {
  return isLoopbackPeer(req) && LOCAL_HOSTS.has(requestHost(req)) && !hasForwardingHeader(req);
}
