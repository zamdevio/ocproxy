/** Loopback peers that terminate a public tunnel or tailnet hop. */
function isLoopbackPeer(peer: string): boolean {
  return peer === 'local' || peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
}

function requestHost(req: Request): string {
  const header = req.headers.get('host');
  if (header) return header.split(':')[0]?.toLowerCase() ?? '';
  try {
    return new URL(req.url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function trustedPublicHop(req: Request, peer: string): boolean {
  if (!isLoopbackPeer(peer)) return false;
  const host = requestHost(req);
  return host.endsWith('.trycloudflare.com') || host.endsWith('.ts.net');
}

/**
 * Key login and client-token throttles. Tunnel and tailnet hops arrive on
 * loopback, so a trusted public Host may use the forwarded client address.
 * Untrusted callers cannot pick their own bucket with X-Forwarded-For.
 */
export function throttleClientKey(req: Request): string {
  const peer = req.headers.get('x-ocproxy-peer') ?? 'local';
  if (!trustedPublicHop(req, peer)) return peer;
  const cf = req.headers.get('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  return peer;
}
