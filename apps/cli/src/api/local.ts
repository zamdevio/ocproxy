import { hasForwardingHeader, isLocalHost, isLoopbackPeer, requestHost } from './surface';

/** Loopback peer, a local Host, and no forwarding headers. */
export function isLocalControl(req: Request): boolean {
  return isLoopbackPeer(req) && isLocalHost(requestHost(req)) && !hasForwardingHeader(req);
}
