/** Loopback peer, not via a tunnel or forwarded proxy hop. */
export function isLocalControl(req: Request): boolean {
  const peer = req.headers.get('x-ocproxy-peer') ?? 'local';
  const loopback = peer === 'local' || peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  return loopback && !req.headers.get('x-forwarded-for');
}
