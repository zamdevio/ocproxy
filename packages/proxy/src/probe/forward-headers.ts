import type { Wire } from '../upstreams/types';

const HOP_BY_HOP = new Set([
  'connection',
  'proxy-connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'host',
  'content-length',
]);

/** Credential headers that belong to the client, never to an upstream or node. */
const CREDENTIAL_HEADERS = ['authorization', 'x-api-key', 'x-goog-api-key'];

/** Browser-only headers that must not leave this origin. */
const BROWSER_HEADERS = new Set(['cookie', 'origin', 'referer']);

const ANTHROPIC_HEADERS = new Set(['anthropic-version', 'anthropic-beta']);

/**
 * One header builder for all four outbound sites (main attempt, failover
 * candidates, and both mesh hops). Strips hop-by-hop and client credential
 * headers everywhere; Anthropic protocol headers stay only on the anthropic
 * wire so they never reach an OpenAI-compatible or Google upstream.
 */
export function forwardHeaders(req: Request, wire: Wire): Headers {
  const out = new Headers();
  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || CREDENTIAL_HEADERS.includes(lower) || BROWSER_HEADERS.has(lower)) return;
    if (lower.startsWith('sec-')) return;
    if (ANTHROPIC_HEADERS.has(lower) && wire !== 'anthropic') return;
    out.set(key, value);
  });
  return out;
}
