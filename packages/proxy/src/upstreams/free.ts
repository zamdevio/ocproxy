import { bearer, genericUrl, modelsAt } from './shared';
import type { UpstreamAdapter } from './types';

const DEFAULT = 'https://opencode.ai/inference/openai/v1';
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

// ---- caller sessions: reuse a valid client-provided id, else rotate per caller
const HINT_RE = /^ses_[0-9a-f]{12}[0-9A-Za-z]{14}$/;
const callerSessions = new Map<string, { id: string; at: number }>();

function sessionFor(now: number, ttl: number, hint: string | null, ip: string, ua: string): string {
  if (hint && HINT_RE.test(hint)) return hint;
  const key = `${ip}|${ua}`;
  const cur = callerSessions.get(key);
  if (!cur || now - cur.at > ttl) {
    const next = { id: freeSessionId(now), at: now };
    callerSessions.set(key, next);
    return next.id;
  }
  cur.at = now;
  return cur.id;
}

export const opencodeFreeAdapter: UpstreamAdapter = {
  type: 'opencode-free',
  wire: 'openai',
  defaultBaseUrl: DEFAULT,
  buildUrl: (ctx) => genericUrl(ctx, DEFAULT),
  applyAuth(ctx, headers) {
    const identity = (ctx.config.identity ?? {}) as Record<string, string | undefined>;
    headers.set('authorization', bearer(ctx.cfg.api_key ?? identity.authorization));
    if (identity.user_agent) headers.set('user-agent', identity.user_agent);
    if (identity.client) headers.set('x-opencode-client', identity.client);
    if (identity.org) headers.set('x-opencode-org-id', identity.org);
    if (identity.project) headers.set('x-opencode-project', identity.project);
    // Session parity with the CLI: reuse a valid client-provided ses_ id
    // (opencode-as-client keeps one per session); otherwise rotate per caller
    // identity with a TTL, like the legacy impostor.
    const callerUa = headers.get('user-agent') ?? 'unknown';
    const ttl = Number(ctx.config.session_ttl_ms ?? 1_800_000);
    const ip =
      headers.get('x-forwarded-for') ?? headers.get('cf-connecting-ip') ?? headers.get('x-ocproxy-peer') ?? 'local';
    const session = ctx.cfg.session ?? sessionFor(ctx.now, ttl, headers.get('x-opencode-session'), ip, callerUa);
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
