import {
  type Config,
  type ConfigLoader,
  createConfigLoader,
  createConfigStore,
  hasAdminToken,
  mintAdminToken,
  readUsage,
  tailscaleIp,
  verifyAdminToken,
} from '@ocproxy/core';
import {
  PAIRING_TTL_MS,
  type PairingRecord,
  clearPairingRecord,
  isPairingExpired,
  mintPairingSecret,
  readPairingRecord,
  verifyPairingHash,
} from '@ocproxy/core';
import {
  type DashboardSession,
  type RevokeScope,
  type SessionHook,
  inRevokeScope,
  onHost,
  parseHostPattern,
  parseRevokeScope,
  sessionExpired,
  sessionLifetime,
  storedSurface,
} from '../dashboard-sessions';
import { EventHub, sseStream } from '../events';
import { fail, ok, print, show } from '../output';
import { quickTunnelUrl } from '../services';
import { isRunning, readService, serviceStatus, stopService } from '../services';
import { revokeAllDashboardSessions } from '../session-control';
import { tailscaleServeUrl } from '../tailscale-control';
import type { CliContext } from '../types';
import { findWebDir } from '../web-assets';
import { isLocalControl as isLoopbackOnly } from './local-control';
import { handleSettingsApi } from './settings-api';
import { handleApi } from './ui-api';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

type Session = DashboardSession;

interface StoredSession extends Session {
  hash: string;
}

function requestHost(req: Request): string {
  const raw = req.headers.get('host') ?? '';
  try {
    return new URL(req.url).hostname.toLowerCase() || raw.split(':')[0]?.toLowerCase() || '';
  } catch {
    return raw.split(':')[0]?.toLowerCase() ?? '';
  }
}

function peerAddress(req: Request): string {
  return req.headers.get('x-ocproxy-peer') ?? 'local';
}

function isLoopbackPeer(req: Request): boolean {
  const peer = peerAddress(req);
  return peer === 'local' || peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
}

/** Local CLI control: loopback peer, not via a tunnel/proxy hop. */
function isLocalControl(req: Request): boolean {
  return isLoopbackOnly(req);
}

/** Only a loopback peer may mint pairing links: a remote caller could mint a
 *  link and pair itself. The server runtime stamps the peer address. */
function canMint(req: Request): boolean {
  return isLocalControl(req);
}

function isLocalHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

/** Public tunnel or tailscale HTTPS surface. The local hop is plain HTTP. */
function isPublicSurface(req: Request): boolean {
  const host = requestHost(req);
  if (host.endsWith('.trycloudflare.com') || host.endsWith('.ts.net')) return true;
  return isLoopbackPeer(req) && !isLocalHost(host) && host.length > 0;
}

function isTailscaleAddress(value: string): boolean {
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
function remoteSurface(req: Request): 'tailscale' | 'cloudflared' | 'outside' | null {
  const host = requestHost(req);
  const peer = peerAddress(req);
  if (host.endsWith('.ts.net') || isTailscaleAddress(host) || isTailscaleAddress(peer)) return 'tailscale';
  if (host.endsWith('.trycloudflare.com')) return 'cloudflared';
  if (isPublicSurface(req)) return 'cloudflared';
  if (!isLoopbackPeer(req)) return isTailscaleAddress(peer) ? 'tailscale' : 'outside';
  return null;
}

function dashboardBlocked(req: Request, config: Config): boolean {
  const surface = remoteSurface(req);
  if (!surface) return false;
  if (config.ui?.expose === false) return true;
  if (surface === 'tailscale') return config.ui?.expose_tailscale === false;
  if (surface === 'outside') {
    return config.ui?.expose_tailscale === false || config.ui?.expose_cloudflared === false;
  }
  return config.ui?.expose_cloudflared === false;
}

function cookieSecure(req: Request): boolean {
  try {
    if (new URL(req.url).protocol === 'https:') return true;
  } catch {
    /* ignore malformed URL */
  }
  if (isPublicSurface(req)) return true;
  // Trust a forwarded proto only from the local terminator (cloudflared, tailscale serve).
  return isLoopbackPeer(req) && req.headers.get('x-forwarded-proto') === 'https';
}

interface PairingState {
  record: PairingRecord;
  used: boolean;
}

function webDist(ctx: CliContext): string | null {
  return findWebDir(ctx);
}

function stampTheme(html: string, cookieHeader: string | null): string {
  const cookies = parseCookies(cookieHeader);
  const mode = cookies.theme;
  const resolved = cookies.theme_resolved;
  const dark = mode === 'dark' || (mode !== 'light' && resolved === 'dark');
  const light = mode === 'light' || (mode !== 'dark' && resolved === 'light');
  if (!dark && !light) return html;
  const bg = dark ? '#0E0F12' : '#FAF9F5';
  const scheme = dark ? 'dark' : 'light';
  const cls = dark ? ' class="dark"' : '';
  return html
    .replace(
      '<html lang="en">',
      `<html lang="en"${cls} data-theme="${scheme}" style="background-color:${bg};color-scheme:${scheme}">`,
    )
    .replace('<body>', `<body style="background-color:${bg};color-scheme:${scheme}">`);
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

// Dashboard pages are same-origin only: no inline scripts, no framing, no
// referrer leaks. Inline styles stay allowed (the login page and React use them).
const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', ...SECURITY_HEADERS },
  });
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string,
  );
}

function loginPage(error = '', notice = ''): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ocproxy login</title>
<style>
:root{color-scheme:dark light}
*{box-sizing:border-box}
body{font:15px/1.5 ui-sans-serif,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#0b0b0c;color:#eee}
main{width:min(380px,92vw);display:grid;gap:14px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:18px;letter-spacing:.2px}
.brand .mark{width:18px;height:18px;border-radius:5px;background:linear-gradient(135deg,#eee,#888)}
form{display:grid;gap:12px;padding:24px;border:1px solid #26262a;border-radius:14px;background:#141416}
p{margin:0;color:#b9b9c0}
code{background:#1d1d21;border:1px solid #2a2a2f;border-radius:5px;padding:1px 5px;font-size:13px}
input,button{font:inherit;padding:11px 12px;border-radius:9px;border:1px solid #333;background:#0f0f11;color:#eee;width:100%}
input:focus{outline:2px solid #4b4b55;outline-offset:1px}
button{cursor:pointer;background:#eee;color:#111;border:0;font-weight:600}
button:hover{background:#fff}
.notice{color:#fbbf24}.err{color:#f87171;min-height:1.2em}
.hint{font-size:13px;color:#8a8a92;text-align:center}
.how{font-size:13px;color:#8a8a92}
.how summary{cursor:pointer;color:#b9b9c0}
.how ol{margin:8px 0 0 18px;padding:0;display:grid;gap:8px}
.how code{font-size:12px}
.how li b{color:#ddd}
</style></head>
<body><main>
<div class="brand"><span class="mark"></span> ocproxy</div>
<form method="post" action="/login">
${notice ? `<p class="notice">${escapeHtml(notice)}</p>` : ''}
<p>Paste a dashboard token below, or skip the form entirely with a
single-use pairing link.</p>
<input name="token" type="password" autofocus autocomplete="current-password" placeholder="dashboard token">
<button type="submit">Sign in</button>
<p class="err">${escapeHtml(error)}</p>
</form>
<details class="how">
<summary>How to get a token</summary>
<ol>
<li><b>Fastest:</b> run <code>ocproxy pair rotate</code> and open the printed
link &mdash; it signs you in directly (single use, expires in 5 minutes).</li>
<li>Run <code>ocproxy pair token --new</code> to mint a fresh dashboard
token (shown once); paste it above or open <code>http://&lt;host&gt;:&lt;port&gt;/?token=&lt;token&gt;</code>
which signs in and strips itself from the URL.</li>
</ol>
</details>
<p class="hint">The token stays on this machine.</p>
</main></body></html>`;
}

function assetsMissingPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ocproxy</title></head>
<body style="font:15px/1.5 system-ui,sans-serif;background:#0b0b0c;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0">
<div><h1>ocproxy</h1><p>Dashboard assets are missing (run <code>pnpm web:build</code>).
The API endpoints on this port still work.</p></div></body></html>`;
}

/**
 * The dashboard side of the unified server: static SPA at `/`, admin API at
 * `/api/*`, pairing and login routes. Session state is in memory; config is
 * reloaded per request so token changes apply without a restart.
 */
export function createDashboardHandler(
  ctx: CliContext,
  sharedLoader?: ConfigLoader,
): (req: Request) => Promise<Response> {
  // Hot reload with a last-good fallback: a bad edit keeps the dashboard up
  // and is reported on /api/config until the file parses again.
  const configLoader = sharedLoader ?? createConfigLoader(ctx.configFile, ctx.runtime);
  // Live event hub: logs + inspector traces stream over /api/events (SSE).
  const events = new EventHub(ctx.runtime, ctx.paths);
  // The pairing hash lives only in this process's memory. At boot a `0600`
  // runtime file (the legacy CLI→server handoff) is consumed if present; from
  // then on `pair` mints fresh links over the local control route below, so
  // the service does not restart and existing sessions survive.
  let pairing: PairingState | null = null;
  const record = readPairingRecord(ctx.runtime, ctx.paths);
  if (record) {
    clearPairingRecord(ctx.runtime, ctx.paths);
    if (!isPairingExpired(ctx.runtime, record)) pairing = { record, used: false };
  }

  const mintPairing = (): { nonce: string; expires_at: string } => {
    const { nonce, record: fresh } = mintPairingSecret(ctx.runtime);
    fresh.expires_at = new Date(ctx.runtime.system.now() + PAIRING_TTL_MS).toISOString();
    pairing = { record: fresh, used: false };
    return { nonce, expires_at: fresh.expires_at };
  };

  const sessions = new Map<string, Session>();
  const sessionFile = ctx.runtime.path.join(ctx.paths.state, 'sessions.json');
  const sessionMax = (config?: Config) => {
    const value = config?.ui?.session_max;
    return typeof value === 'number' && Number.isInteger(value) ? Math.min(50, Math.max(1, value)) : 5;
  };
  const persistSessions = () => {
    const rows: StoredSession[] = [...sessions.entries()].map(([hash, session]) => ({ hash, ...session }));
    try {
      ctx.runtime.fs.mkdirp(ctx.paths.state);
      ctx.runtime.fs.writeText(sessionFile, `${JSON.stringify({ sessions: rows })}\n`);
      ctx.runtime.fs.chmod(sessionFile, 0o600);
    } catch {}
  };
  const loadSessions = () => {
    try {
      if (ctx.runtime.fs.statKind(sessionFile) !== 'file') return;
      const parsed = JSON.parse(ctx.runtime.fs.readText(sessionFile)) as { sessions?: StoredSession[] };
      for (const row of parsed.sessions ?? []) {
        if (!row?.hash || !row.publicId || !row.csrf) continue;
        sessions.set(row.hash, {
          csrf: row.csrf,
          created: row.created,
          seen: row.seen,
          publicId: row.publicId,
          requests: row.requests ?? 0,
          label: row.label ?? 'browser',
          surface: storedSurface(row.surface),
          host: typeof row.host === 'string' ? row.host : '',
        });
      }
    } catch {}
  };
  const trimSessions = (max: number) => {
    if (sessions.size <= max) return;
    const ordered = [...sessions.entries()].sort((a, b) => a[1].seen - b[1].seen);
    while (sessions.size > max && ordered.length > 0) {
      const oldest = ordered.shift();
      if (oldest) sessions.delete(oldest[0]);
    }
  };
  loadSessions();
  const revokeWhere = (match: (session: Session) => boolean): number => {
    let revoked = 0;
    for (const [hash, session] of [...sessions.entries()]) {
      if (!match(session)) continue;
      sessions.delete(hash);
      revoked++;
    }
    if (revoked > 0) persistSessions();
    return revoked;
  };
  const revokeScope = (scope: RevokeScope): number => revokeWhere((session) => inRevokeScope(session, scope));
  const revokeHost = (pattern: string): number => revokeWhere((session) => onHost(session, pattern));
  const sessionHook: SessionHook = {
    count: (scope) => [...sessions.values()].filter((session) => inRevokeScope(session, scope)).length,
    revoke: revokeScope,
    revokeHost,
  };
  const sessionMutate = {
    trim: trimSessions,
    revokeAll: () => revokeWhere(() => true),
    revokeOne: (publicId: string) => revokeWhere((session) => session.publicId === publicId) > 0,
    revokeScope: (scope: RevokeScope, current?: DashboardSession) => ({
      revoked: revokeScope(scope),
      signed_out: current ? inRevokeScope(current, scope) : false,
    }),
    revokeHost: (pattern: string, current?: DashboardSession) => ({
      revoked: revokeHost(pattern),
      signed_out: current ? onHost(current, pattern) : false,
    }),
  };
  const loginFailures = new Map<string, { count: number; blockedUntil: number }>();
  const peerOf = (req: Request) => req.headers.get('x-ocproxy-peer') ?? 'local';

  return async function dashboardFetch(req: Request): Promise<Response> {
    let config: Config;
    try {
      config = configLoader.load();
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid configuration' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    }
    const ttlMs = config.ui?.session_ttl_ms ?? 12 * 60 * 60 * 1000;

    const cookie = (
      req2: Request,
      name: string,
      value: string,
      options: { httpOnly?: boolean; maxAge?: number } = {},
    ) => {
      const parts = [
        `${name}=${encodeURIComponent(value)}`,
        'Path=/',
        'SameSite=Strict',
        `Max-Age=${options.maxAge ?? Math.floor(ttlMs / 1000)}`,
      ];
      if (options.httpOnly !== false) parts.push('HttpOnly');
      if (cookieSecure(req2)) parts.push('Secure');
      return parts.join('; ');
    };

    function currentSession(req2: Request): { id: string; session: Session } | null {
      const id = parseCookies(req2.headers.get('cookie')).ocproxy_session;
      if (!id) return null;
      const hash = ctx.runtime.crypto.sha256(id);
      const session = sessions.get(hash);
      if (!session) return null;
      const now = ctx.runtime.system.now();
      if (sessionExpired(session, now, config)) {
        sessions.delete(hash);
        persistSessions();
        return null;
      }
      session.seen = now;
      session.requests += 1;
      persistSessions();
      return { id: hash, session };
    }

    function createSession(req2: Request): string {
      const id = ctx.runtime.crypto.randomToken(24);
      const now = ctx.runtime.system.now();
      const agent = (req2.headers.get('user-agent') ?? 'browser').replace(/\s+/g, ' ').slice(0, 80);
      const surface = remoteSurface(req2) ?? 'local';
      sessions.set(ctx.runtime.crypto.sha256(id), {
        csrf: ctx.runtime.crypto.randomToken(18),
        created: now,
        seen: now,
        publicId: ctx.runtime.crypto.randomToken(8),
        requests: 0,
        label: agent,
        surface,
        host: requestHost(req2),
      });
      trimSessions(sessionMax(config));
      persistSessions();
      const maxAge = Math.floor(sessionLifetime(config, surface).slidingMs / 1000);
      return cookie(req2, 'ocproxy_session', id, { httpOnly: true, maxAge });
    }

    const url = new URL(req.url);

    if (dashboardBlocked(req, config)) {
      const dashboardPath =
        url.pathname === '/' ||
        url.pathname === '/login' ||
        url.pathname === '/logout' ||
        url.pathname === '/metrics' ||
        url.pathname.startsWith('/api/') ||
        url.pathname.startsWith('/assets/') ||
        url.searchParams.has('pair') ||
        url.searchParams.has('token');
      if (dashboardPath) {
        return new Response(JSON.stringify({ error: 'dashboard is not exposed on this surface' }), {
          status: 403,
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        });
      }
    }

    // `?token=` signs in on any path, including the login page itself, and is
    // stripped from the URL so the secret never lingers in history.
    if (url.searchParams.has('token') && req.method === 'GET') {
      if (verifyAdminToken(ctx.runtime, config, url.searchParams.get('token') ?? '')) {
        url.searchParams.delete('token');
        const target = url.pathname === '/login' ? '/' : `${url.pathname}${url.search}`;
        return new Response(null, {
          status: 302,
          headers: { location: target, 'set-cookie': createSession(req) },
        });
      }
    }

    if (url.pathname === '/login' && req.method === 'GET') {
      const expired = url.searchParams.has('expired') ? 'your session expired; sign in again' : '';
      return html(loginPage('', expired));
    }

    if (url.pathname === '/api/sessions/revoke-all' && req.method === 'POST') {
      if (!isLocalControl(req)) {
        return new Response(JSON.stringify({ error: 'sessions can only be revoked from this machine' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        });
      }
      const revoked = sessions.size;
      sessions.clear();
      persistSessions();
      return new Response(JSON.stringify({ ok: true, revoked }), { headers: { 'content-type': 'application/json' } });
    }

    // Local control route: `pair` mints fresh links through it without
    // restarting the service (opencode-style). Loopback peers only.
    if (url.pathname === '/api/pair/mint' && req.method === 'POST') {
      if (!canMint(req)) {
        return new Response(JSON.stringify({ error: 'pairing links can only be minted from this machine' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(mintPairing()), { headers: { 'content-type': 'application/json' } });
    }

    if (url.pathname === '/login' && req.method === 'POST') {
      const now = ctx.runtime.system.now();
      const peer = peerOf(req);
      const entry = loginFailures.get(peer) ?? { count: 0, blockedUntil: 0 };
      if (now < entry.blockedUntil) {
        return html(loginPage('too many attempts, wait a moment'), 429);
      }
      const form = new URLSearchParams(await req.text());
      const candidate = form.get('token') ?? '';
      if (!hasAdminToken(config) || !verifyAdminToken(ctx.runtime, config, candidate)) {
        entry.count++;
        if (entry.count >= 5) {
          entry.blockedUntil = now + 30_000;
          entry.count = 0;
        }
        loginFailures.set(peer, entry);
        return html(loginPage('invalid token'), 401);
      }
      loginFailures.delete(peer);
      return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': createSession(req) } });
    }

    // Pairing: ?pair=<nonce> is single-use and short-lived; it signs in,
    // sets the session cookie and redirects to / so the secret leaves the
    // URL and browser history.
    if (url.searchParams.has('pair') && req.method === 'GET') {
      const presented = url.searchParams.get('pair') ?? '';
      const valid =
        pairing !== null &&
        !pairing.used &&
        !isPairingExpired(ctx.runtime, pairing.record) &&
        verifyPairingHash(ctx.runtime.crypto, presented, pairing.record);
      if (valid && pairing) {
        pairing.used = true;
        return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': createSession(req) } });
      }
      return new Response(null, { status: 302, headers: { location: '/login' } });
    }

    const active = currentSession(req);
    // Local CLI may list/revoke dashboard sessions without a browser cookie.
    // Remote surfaces still require a paired session (control plane).
    const localSessionApi =
      isLocalControl(req) &&
      ((url.pathname === '/api/sessions' && req.method === 'GET') ||
        (url.pathname === '/api/sessions/revoke-surface' && req.method === 'POST') ||
        (url.pathname === '/api/sessions/revoke-host' && req.method === 'POST') ||
        (url.pathname.startsWith('/api/sessions/') && req.method === 'DELETE'));
    if (!active) {
      if (!localSessionApi) {
        if (url.pathname.startsWith('/api/')) {
          if (!hasAdminToken(config) && !pairing) {
            return new Response(
              JSON.stringify({ error: 'dashboard not configured: run `ocproxy pair` to generate a link' }),
              { status: 503, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response(JSON.stringify({ error: 'unauthorized' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(null, { status: 302, headers: { location: '/login' } });
      }
    }

    if (active && req.method !== 'GET' && req.method !== 'HEAD') {
      const header = req.headers.get('x-ocproxy-csrf') ?? '';
      let formCsrf = '';
      if (!header) {
        const clone = req.clone();
        formCsrf = new URLSearchParams(await clone.text()).get('_csrf') ?? '';
      }
      if (!ctx.runtime.crypto.timingSafeEqual(header || formCsrf, active.session.csrf)) {
        return new Response(JSON.stringify({ error: 'csrf' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/logout' && req.method === 'POST') {
      if (!active) {
        return new Response(JSON.stringify({ error: 'unauthorized' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      sessions.delete(active.id);
      persistSessions();
      return new Response(null, {
        status: 302,
        headers: { location: '/login', 'set-cookie': cookie(req, 'ocproxy_session', '', { maxAge: 0 }) },
      });
    }

    if (url.pathname === '/api/session') {
      if (!active) {
        return new Response(JSON.stringify({ error: 'unauthorized' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ csrf: active.session.csrf }), {
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      });
    }

    if (url.pathname === '/api/sessions' && req.method === 'GET') {
      const list = [...sessions.entries()].map(([id, session]) => ({
        id: session.publicId,
        created: session.created,
        seen: session.seen,
        requests: session.requests,
        label: session.label,
        surface: session.surface,
        host: session.host,
        current: active ? id === active.id : false,
      }));
      return new Response(JSON.stringify({ sessions: list, max: sessionMax(config), presets: [3, 5, 10, 20] }), {
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      });
    }

    if (url.pathname === '/api/sessions/limit' && req.method === 'POST') {
      if (!active) {
        return new Response(JSON.stringify({ error: 'unauthorized' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      const body = (await req.json().catch(() => ({}))) as { max?: number };
      const max = Number(body.max);
      if (!Number.isInteger(max) || max < 1 || max > 50) {
        return new Response(JSON.stringify({ error: 'max must be an integer from 1 to 50' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      const store = createConfigStore(ctx.configFile, ctx.runtime);
      store.update((draft) => {
        draft.ui = { ...(draft.ui ?? {}), session_max: max };
      });
      const others = [...sessions.entries()].filter(([id]) => id !== active.id).sort((a, b) => a[1].seen - b[1].seen);
      while (sessions.size > max && others.length > 0) {
        const oldest = others.shift();
        if (oldest) sessions.delete(oldest[0]);
      }
      if (sessions.size > max) trimSessions(max);
      persistSessions();
      return new Response(JSON.stringify({ ok: true, max }), {
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.pathname === '/api/sessions/revoke-surface' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { surface?: string };
      const scope = parseRevokeScope(body.surface);
      if (!scope) {
        return new Response(JSON.stringify({ error: 'surface must be remote, cloudflared, tailscale, or outside' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      const signedOut = active ? inRevokeScope(active.session, scope) : false;
      const revoked = revokeScope(scope);
      return new Response(JSON.stringify({ ok: true, revoked, scope, signed_out: signedOut }), {
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.pathname === '/api/sessions/revoke-host' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { host?: string };
      const pattern = parseHostPattern(body.host);
      if (!pattern) {
        return new Response(JSON.stringify({ error: 'host must be a hostname or *.suffix' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      const signedOut = active ? onHost(active.session, pattern) : false;
      const revoked = revokeHost(pattern);
      return new Response(JSON.stringify({ ok: true, revoked, host: pattern, signed_out: signedOut }), {
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.pathname === '/api/sessions/revoke-others' && req.method === 'POST') {
      if (!active) {
        return new Response(JSON.stringify({ error: 'unauthorized' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      for (const id of [...sessions.keys()]) {
        if (id !== active.id) sessions.delete(id);
      }
      persistSessions();
      return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
    }

    if (url.pathname.startsWith('/api/sessions/') && req.method === 'DELETE') {
      const publicId = decodeURIComponent(url.pathname.slice('/api/sessions/'.length));
      if (publicId === 'revoke-all') {
        sessions.clear();
        persistSessions();
        return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
      }
      for (const [id, session] of sessions) {
        if (session.publicId === publicId) {
          sessions.delete(id);
          persistSessions();
          return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
        }
      }
      return new Response(JSON.stringify({ error: 'session not found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    }

    // Live push channel (session-protected): logs, inspector traces, health.
    if (url.pathname === '/api/events') {
      return sseStream(events, ctx.runtime, ctx.paths);
    }

    if (url.pathname === '/metrics') {
      if (config.ui?.metrics !== true) return new Response('metrics disabled\n', { status: 404 });
      const usage = readUsage(ctx.runtime, ctx.paths, 7 * 86_400_000);
      const lines = [
        '# HELP ocproxy_requests_total Upstream requests in the last 7 days.',
        '# TYPE ocproxy_requests_total counter',
        `ocproxy_requests_total ${usage.totals.requests}`,
        '# TYPE ocproxy_errors_total counter',
        `ocproxy_errors_total ${usage.totals.errors}`,
        '# TYPE ocproxy_bytes_in_total counter',
        `ocproxy_bytes_in_total ${usage.totals.bytesIn}`,
        '# TYPE ocproxy_bytes_out_total counter',
        `ocproxy_bytes_out_total ${usage.totals.bytesOut}`,
        ...Object.entries(usage.byUpstream).map(
          ([name, totals]) => `ocproxy_upstream_requests_total{upstream="${name}"} ${totals.requests}`,
        ),
        '',
      ];
      return new Response(lines.join('\n'), { headers: { 'content-type': 'text/plain; version=0.0.4' } });
    }

    if (url.pathname.startsWith('/api/')) {
      const handled = await handleSettingsApi(ctx, req, url, sessionMutate);
      if (handled) return handled;
      return handleApi(ctx, req, url, {
        reloadError: configLoader.error(),
        lastGood: configLoader.lastGood(),
        sessions: sessionHook,
        surface: remoteSurface(req) ?? 'local',
      });
    }

    const root = webDist(ctx);
    if (!root) return html(assetsMissingPage());
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    let file = ctx.runtime.path.join(root, rel);
    if (ctx.runtime.fs.statKind(file) !== 'file') file = ctx.runtime.path.join(root, 'index.html');
    const ext = ctx.runtime.path.extname(file);
    // Vite assets are content-hashed: cache them forever; the SPA entry must
    // revalidate so a new build is picked up.
    const headers: Record<string, string> = {
      'content-type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
      'cache-control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (ext === '.html') Object.assign(headers, SECURITY_HEADERS);
    let body = ctx.runtime.fs.readText(file);
    if (ext === '.html') body = stampTheme(body, req.headers.get('cookie'));
    return new Response(body, { headers });
  };
}

/** After minting a dashboard token, hand back ready-to-open signed-in links
 * for every surface (local, tailnet direct, tailscale serve, tunnel). */
async function printTokenLinks(ctx: CliContext, token: string): Promise<void> {
  try {
    const record = readService(ctx, 'proxy');
    if (!isRunning(ctx, record)) return;
    const port = record?.port ?? 7410;
    const q = `?token=${encodeURIComponent(token)}`;
    const tailnetIp = await tailscaleIp(ctx.runtime.process);
    const serveUrl = await tailscaleServeUrl(ctx.runtime.process);
    const tunnel = quickTunnelUrl(ctx);
    print('', ctx.opts);
    print('open to sign in:', ctx.opts);
    print(`local   http://127.0.0.1:${port}/${q}`, ctx.opts);
    if (tailnetIp) print(`tailnet http://${tailnetIp}:${port}/${q}`, ctx.opts);
    if (serveUrl) print(`serve   ${serveUrl}/${q}`, ctx.opts);
    if (tunnel) print(`tunnel  ${tunnel}/${q}`, ctx.opts);
  } catch {}
}

export async function uiTokenCommand(ctx: CliContext, args: string[]): Promise<void> {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const setNew = ctx.flags.new === true || ctx.flags.new === 'true';
  const provided = typeof ctx.flags.new === 'string' && ctx.flags.new !== 'true' ? ctx.flags.new : args[0];
  const remove = ctx.flags.remove === true || ctx.flags.remove === 'true';

  if (remove) {
    store.update((draft) => {
      if (draft.ui) {
        draft.ui.token_hash = undefined;
        draft.ui.token_prefix = undefined;
        draft.ui.token = undefined;
      }
    });
    show(
      'pair token',
      [
        ['token', 'unset'],
        ['pairing', 'links still work'],
        ['next', 'ocproxy pair rotate'],
      ],
      ctx.opts,
      { token: null, prefix: null, removed: true },
    );
    return;
  }

  if (setNew || provided !== undefined) {
    const minted = mintAdminToken(ctx.runtime);
    const token = provided ?? minted.token;
    store.update((draft) => {
      draft.ui = {
        ...draft.ui,
        token_hash: ctx.runtime.crypto.sha256(token),
        token_prefix: token.slice(0, 12),
        token_expires_at: undefined,
      };
      if (draft.ui) draft.ui.token = undefined;
    });
    if (ctx.opts.json) {
      print({ prefix: token.slice(0, 12), token: provided ? undefined : token, shown_once: !provided }, ctx.opts);
      return;
    }
    show(
      'pair token',
      [
        ['prefix', token.slice(0, 12)],
        ['token', provided ? 'saved' : token],
        ['note', provided ? 'stored hash only' : 'shown once; only the hash is saved'],
        ['next', 'sign in on the dashboard, or ocproxy pair token --new'],
      ],
      ctx.opts,
    );
    if (!provided) print('  store it now: it is shown once and only the hash is saved', ctx.opts);
    await printTokenLinks(ctx, token);
    return;
  }

  // Bare `pair token`: help + what is currently configured.
  const ui = store.read().ui;
  const set = hasAdminToken(store.read());
  show(
    'pair token',
    [
      ['current', set ? (ui?.token_prefix ?? '-') : 'unset'],
      ['stored', 'hash only'],
      ['next', 'ocproxy pair token --new'],
      ['or', 'ocproxy pair rotate'],
    ],
    ctx.opts,
    { prefix: set ? (ui?.token_prefix ?? null) : null, set },
  );
}

export async function uiCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? '';
  if (sub === 'status') return serviceStatus(ctx, 'proxy');
  if (sub === 'stop') return stopService(ctx, 'proxy');
  if (sub === 'logout') {
    await revokeAllDashboardSessions(ctx, 'pair logout');
    return;
  }
  if (sub === 'token') return uiTokenCommand(ctx, args.slice(1));
  fail(`pair ${sub}: unknown subcommand (start, status, stop, logout, rotate, restart, token, url)`, ctx.opts);
}
