import { bearer, genericUrl, modelsAt } from './shared';
import type { UpstreamAdapter } from './types';

const DEFAULT = 'https://opencode.ai/zen/v1';
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const HEX = '0123456789abcdef';

function rand(chars: string, n: number): string {
  const out = new Array(n);
  const buf = crypto.getRandomValues(new Uint8Array(n));
  for (let i = 0; i < n; i++) out[i] = chars[(buf[i] as number) % chars.length] as string;
  return out.join('');
}

let counter = 0n;
let lastTimestamp = 0;

/** OpenCode's Identifier.create(descending): 6 timestamp bytes + 14 base62. */
function idPrefix(now: number): string {
  if (now !== lastTimestamp) {
    lastTimestamp = now;
    counter = 0n;
  }
  counter++;
  const value = ~(BigInt(now) * 0x1000n + counter);
  let out = '';
  for (let i = 0; i < 6; i++)
    out += Number((value >> BigInt(40 - 8 * i)) & 0xffn)
      .toString(16)
      .padStart(2, '0');
  return out;
}

export function freeSessionId(now: number): string {
  return `ses_${idPrefix(now)}${rand(B62, 14)}`;
}

function trace(): { b3: string; traceparent: string } {
  const id = rand(HEX, 32);
  const span = rand(HEX, 16);
  return { b3: `${id}-${span}-1-${rand(HEX, 16)}`, traceparent: `00-${id}-${span}-01` };
}

let stickySession: string | undefined;

export const opencodeFreeAdapter: UpstreamAdapter = {
  type: 'opencode-free',
  defaultBaseUrl: DEFAULT,
  buildUrl: (ctx) => genericUrl(ctx, DEFAULT),
  applyAuth(ctx, headers) {
    const identity = (ctx.config.identity ?? {}) as Record<string, string | undefined>;
    headers.set('authorization', bearer(ctx.cfg.api_key ?? identity.authorization));
    if (identity.user_agent) headers.set('user-agent', identity.user_agent);
    if (identity.client) headers.set('x-opencode-client', identity.client);
    if (identity.org) headers.set('x-opencode-org-id', identity.org);
    if (identity.project) headers.set('x-opencode-project', identity.project);
    // One sticky session per server process, like the CLI keeping one per
    // session; an explicit override in the upstream config still wins.
    let session = ctx.cfg.session;
    if (!session) {
      stickySession ||= freeSessionId(ctx.now);
      session = stickySession;
    }
    headers.set('x-opencode-session', session);
    headers.set('x-opencode-session-id', session);
    // The CLI also tags every request with these; the fingerprint was missing
    // them and the free lane gate counts that against the request.
    headers.set('x-session-id', session);
    headers.set('x-session-affinity', session);
    const { b3, traceparent } = trace();
    headers.set('b3', b3);
    headers.set('traceparent', traceparent);
  },
  modelsUrl(ctx) {
    return modelsAt(ctx);
  },
  modelsHeaders(ctx) {
    const identity = (ctx.config.identity ?? {}) as Record<string, string | undefined>;
    return {
      authorization: bearer(ctx.cfg.api_key ?? identity.authorization),
      'user-agent': identity.user_agent ?? 'ocproxy/1.0',
      accept: 'application/json',
    };
  },
};
