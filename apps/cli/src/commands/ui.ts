import {
  type Config,
  type ConfigLoader,
  createConfigLoader,
  createConfigStore,
  hasAdminToken,
  readUsage,
  tailscaleIp,
  throttleClientKey,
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
import { handleApi } from '../api';
import { controlErrorResponse } from '../api/hooks';
import { isLocalControl } from '../api/local';
import { handleSessionApi } from '../api/session';
import { handleSettingsApi } from '../api/settings';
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
} from '../auth/sessions';
import { controlOrFail } from '../control';
import { clearDashboardToken, dashboardTokenStatus, setDashboardToken } from '../control/pair';
import { revokeAllDashboardSessions } from '../control/session';
import { tailscaleServeUrl } from '../control/tailscale';
import { EventHub, sseStream } from '../events';
import { fail, ok, print, show } from '../output';
import { ensureLocalControlSecret, presentedLocalControl } from '../service/local-control';
import { quickTunnelUrl } from '../service/services';
import { isRunning, readService, serviceStatus, stopService } from '../service/services';
import { findWebDir } from '../service/web-assets';
import type { CliContext } from '../types';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

const TEXT_ASSET_EXTS = new Set(['.html', '.js', '.css', '.svg', '.json', '.txt', '.map']);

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
  const bg = dark ? '#101010' : '#f8f8f8';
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

/**
 * Full-page recovery card for browser document navigations to a blocked surface.
 * The SPA never loads on a first visit here, so the server renders the same
 * surface-aware guidance the client recovery card would show.
 */
function blockedPage(surface: 'tailscale' | 'cloudflared' | 'outside' | null, host: string): string {
  const title =
    surface === 'cloudflared'
      ? 'The dashboard is not exposed on this tunnel'
      : surface === 'tailscale'
        ? 'The dashboard is not exposed on the tailnet'
        : 'The dashboard is not exposed on this surface';
  const setting =
    surface === 'cloudflared'
      ? '“Dashboard on public tunnels” and “Dashboard on cloudflared”'
      : surface === 'tailscale'
        ? '“Dashboard on tailscale”'
        : 'the dashboard on this surface';
  const cmd =
    surface === 'cloudflared'
      ? 'ocproxy config set ui.expose_cloudflared true'
      : surface === 'tailscale'
        ? 'ocproxy config set ui.expose_tailscale true'
        : 'ocproxy config set ui.expose true';
  const dataPlane = surface === 'tailscale' ? ' on the tailnet' : surface === 'cloudflared' ? ' on this tunnel' : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} — ocproxy</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f8f8f8">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#101010">
<style>
@font-face{font-family:"Inter Variable";src:url("/inter.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}
:root{--bg:#f8f8f8;--surface:#fcfcfc;--ink:#171717;--muted:#666666;--rule:#e5e5e5;--accent:#034cff;--btn-primary-bg:#171717;--btn-primary-ink:#fcfcfc;color-scheme:light}
html.dark,html[data-theme="dark"]{--bg:#101010;--surface:#1c1c1c;--ink:rgba(255,255,255,.936);--muted:rgba(255,255,255,.494);--rule:#282828;--accent:#9dbefe;--btn-primary-bg:#ededed;--btn-primary-ink:#171717;color-scheme:dark}
@media (prefers-color-scheme:dark){html:not([data-theme="light"]):not(.dark){--bg:#101010;--surface:#1c1c1c;--ink:rgba(255,255,255,.936);--muted:rgba(255,255,255,.494);--rule:#282828;--accent:#9dbefe;--btn-primary-bg:#ededed;--btn-primary-ink:#171717;color-scheme:dark}}
*{box-sizing:border-box}
body{font:14px/1.5 "Inter Variable",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;font-weight:440;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;background:var(--bg);color:var(--ink)}
main{width:min(480px,100%);display:grid;gap:14px;padding:24px;border:1px solid var(--rule);border-radius:8px;background:var(--surface)}
.brand{display:flex;align-items:center;gap:10px;font-weight:670;font-size:18px;letter-spacing:-.16px}
.brand .mark{width:18px;height:18px;border-radius:5px;background:#171717}
html.dark .brand .mark,html[data-theme="dark"] .brand .mark{background:#ededed}
h1{font-size:16px;font-weight:620;margin:0}
p{margin:0;color:var(--muted);font-size:13px}
ol{margin:0;padding-left:20px;display:grid;gap:10px;font-size:13px}
code{background:var(--surface);border:1px solid var(--rule);border-radius:4px;padding:1px 5px;font-size:12px;font-family:ui-monospace,"SF Mono",Menlo,monospace}
code.host{word-break:break-all}
a.btn{display:inline-block;text-align:center;text-decoration:none;padding:8px 12px;border-radius:6px;width:100%;background:var(--btn-primary-bg);color:var(--btn-primary-ink);font-weight:530;font-size:13px}
</style>
<script src="/theme.js"></script>
</head>
<body><main>
<div class="brand"><span class="mark"></span> ocproxy</div>
<h1>${escapeHtml(title)}</h1>
<p>This page is on <code class="host">${escapeHtml(host)}</code>. Dashboard exposure is turned off here, so the sign-in page is intentionally unavailable.</p>
<ol>
<li>From this machine, open <code>http://127.0.0.1:7410</code> and sign in.</li>
<li>Go to Settings and turn on ${setting}.</li>
<li>Or run <code>${escapeHtml(cmd)}</code>.</li>
<li>The data plane (<code>/v1/…</code>) still answers${dataPlane}.</li>
</ol>
<a class="btn" href="/">Retry</a>
</main></body></html>`;
}

const LOGIN_PUBLIC = new Set(['/favicon.svg', '/apple-touch-icon.png', '/inter.woff2', '/theme.js']);

function loginPage(error = '', notice = ''): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ocproxy login</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f8f8f8">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#101010">
<style>
@font-face{font-family:"Inter Variable";src:url("/inter.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}
:root{--bg:#f8f8f8;--surface:#fcfcfc;--surface-2:#f3f3f3;--ink:#171717;--muted:#666666;--rule:#e5e5e5;--rule-strong:rgba(11,6,0,.162);--accent:#034cff;--warn:#95671b;--danger:#ed4831;--btn-primary-bg:#171717;--btn-primary-ink:#fcfcfc;--focus-ring:color-mix(in srgb,var(--accent) 72%,transparent);color-scheme:light}
html.dark,html[data-theme="dark"]{--bg:#101010;--surface:#1c1c1c;--surface-2:rgba(255,255,255,.059);--ink:rgba(255,255,255,.936);--muted:rgba(255,255,255,.494);--rule:#282828;--rule-strong:rgba(255,255,255,.195);--accent:#9dbefe;--warn:#f5b238;--danger:#fc533a;--btn-primary-bg:#ededed;--btn-primary-ink:#171717;--focus-ring:color-mix(in srgb,var(--accent) 42%,transparent);color-scheme:dark}
@media (prefers-color-scheme:dark){html:not([data-theme="light"]):not(.dark){--bg:#101010;--surface:#1c1c1c;--surface-2:rgba(255,255,255,.059);--ink:rgba(255,255,255,.936);--muted:rgba(255,255,255,.494);--rule:#282828;--rule-strong:rgba(255,255,255,.195);--accent:#9dbefe;--warn:#f5b238;--danger:#fc533a;--btn-primary-bg:#ededed;--btn-primary-ink:#171717;--focus-ring:color-mix(in srgb,var(--accent) 42%,transparent);color-scheme:dark}}
*{box-sizing:border-box}
body{font:14px/1.5 "Inter Variable",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;font-weight:440;display:grid;place-items:center;min-height:100vh;margin:0;background:var(--bg);color:var(--ink)}
main{width:min(380px,92vw);display:grid;gap:14px}
.brand{display:flex;align-items:center;gap:10px;font-weight:670;font-size:18px;letter-spacing:-.16px}
.brand .mark{width:18px;height:18px;border-radius:5px;background:#171717;box-shadow:inset 0 0 0 1px var(--rule)}
html.dark .brand .mark,html[data-theme="dark"] .brand .mark{background:#ededed}
form{display:grid;gap:12px;padding:24px;border:1px solid var(--rule);border-radius:8px;background:var(--surface)}
p{margin:0;color:var(--muted);font-size:13px}
code{background:var(--surface-2);border:1px solid var(--rule);border-radius:4px;padding:1px 5px;font-size:12px;font-family:ui-monospace,"SF Mono",Menlo,monospace}
input,button{font:inherit;padding:8px 12px;border-radius:6px;width:100%}
input{height:36px;border:1px solid var(--rule);background:var(--surface);color:var(--ink)}
input:focus-visible,button:focus-visible,summary:focus-visible{outline:2px solid var(--focus-ring);outline-offset:2px}
button{cursor:pointer;background:var(--btn-primary-bg);color:var(--btn-primary-ink);border:0;font-weight:530;font-size:13px}
button:hover{opacity:.92}
.notice{color:var(--warn)}.err{color:var(--danger);min-height:1.2em}
.hint{font-size:12px;color:var(--muted);text-align:center}
.how{font-size:12px;color:var(--muted)}
.how summary{cursor:pointer;color:var(--ink)}
.how ol{margin:8px 0 0 18px;padding:0;display:grid;gap:8px}
.how code{font-size:12px}
.how li b{color:var(--ink);font-weight:530}
</style>
<script src="/theme.js"></script>
</head>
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
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ocproxy</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<style>body{font:14px/1.5 "Inter Variable",ui-sans-serif,system-ui,sans-serif;background:#f8f8f8;color:#171717;display:grid;place-items:center;min-height:100vh;margin:0}h1{font-size:20px;font-weight:670;margin:0 0 8px}p{margin:0;color:#666666}code{font-family:ui-monospace,Menlo,monospace}</style>
</head>
<body><div><h1>ocproxy</h1><p>Dashboard assets are missing (run <code>pnpm web:build</code>).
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
  const trimSessions = (max: number, keepId?: string) => {
    if (sessions.size <= max) return;
    const others = [...sessions.entries()].filter(([id]) => id !== keepId).sort((a, b) => a[1].seen - b[1].seen);
    while (sessions.size > max && others.length > 0) {
      const oldest = others.shift();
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
  const localSecret = ensureLocalControlSecret(ctx);
  const cliControl = (req: Request): boolean => isLocalControl(req) && presentedLocalControl(ctx, req, localSecret);
  const loginFailures = new Map<string, { count: number; blockedUntil: number }>();
  const peerOf = (req: Request) => throttleClientKey(req);
  const noteLoginFailure = (peer: string, now: number) => {
    const entry = loginFailures.get(peer) ?? { count: 0, blockedUntil: 0 };
    entry.count++;
    if (entry.count >= 5) {
      entry.blockedUntil = now + 30_000;
      entry.count = 0;
    }
    loginFailures.set(peer, entry);
  };

  const csrfOk = async (req: Request, active: { session: Session }): Promise<boolean> => {
    const header = req.headers.get('x-ocproxy-csrf') ?? '';
    let formCsrf = '';
    if (!header) {
      const clone = req.clone();
      formCsrf = new URLSearchParams(await clone.text()).get('_csrf') ?? '';
    }
    return ctx.runtime.crypto.timingSafeEqual(header || formCsrf, active.session.csrf);
  };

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
        // Document navigations can't run the SPA to show the recovery card, so
        // answer with a styled HTML page carrying the same instructions.
        const wantsHtml = (req.headers.get('accept') ?? '').includes('text/html');
        if (wantsHtml || url.pathname === '/' || url.pathname === '/login') {
          const page = stampTheme(blockedPage(remoteSurface(req), requestHost(req)), req.headers.get('cookie'));
          return html(page, 403);
        }
        return new Response(
          JSON.stringify({ error: 'dashboard is not exposed on this surface', code: 'dashboard_not_exposed' }),
          {
            status: 403,
            headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          },
        );
      }
    }

    // `?token=` signs in on any path, including the login page itself, and is
    // stripped from the URL so the secret never lingers in history.
    if (url.searchParams.has('token') && req.method === 'GET') {
      const now = ctx.runtime.system.now();
      const peer = peerOf(req);
      const entry = loginFailures.get(peer) ?? { count: 0, blockedUntil: 0 };
      if (now < entry.blockedUntil) {
        return html(stampTheme(loginPage('too many attempts, wait a moment'), req.headers.get('cookie')), 429);
      }
      if (verifyAdminToken(ctx.runtime, config, url.searchParams.get('token') ?? '')) {
        loginFailures.delete(peer);
        url.searchParams.delete('token');
        const target = url.pathname === '/login' ? '/' : `${url.pathname}${url.search}`;
        return new Response(null, {
          status: 302,
          headers: { location: target, 'set-cookie': createSession(req) },
        });
      }
      noteLoginFailure(peer, now);
    }

    if (url.pathname === '/login' && req.method === 'GET') {
      const expired = url.searchParams.has('expired') ? 'your session expired; sign in again' : '';
      return html(stampTheme(loginPage('', expired), req.headers.get('cookie')));
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && LOGIN_PUBLIC.has(url.pathname)) {
      const root = webDist(ctx);
      if (root) {
        const file = ctx.runtime.path.join(root, url.pathname.replace(/^\/+/, ''));
        if (ctx.runtime.fs.statKind(file) === 'file') {
          const ext = ctx.runtime.path.extname(file);
          const headers: Record<string, string> = {
            'content-type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
            'cache-control': 'no-cache',
          };
          if (req.method === 'HEAD') return new Response(null, { headers });
          if (TEXT_ASSET_EXTS.has(ext)) return new Response(ctx.runtime.fs.readText(file), { headers });
          return new Response(ctx.runtime.fs.readBinary(file), { headers });
        }
      }
    }

    if (url.pathname === '/api/sessions/revoke-all' && req.method === 'POST') {
      if (!isLocalControl(req)) {
        return new Response(JSON.stringify({ error: 'sessions can only be revoked from this machine' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        });
      }
      const active = currentSession(req);
      if (!cliControl(req)) {
        if (!active) {
          return new Response(JSON.stringify({ error: 'unauthorized' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (!(await csrfOk(req, active))) {
          return new Response(JSON.stringify({ error: 'csrf' }), {
            status: 403,
            headers: { 'content-type': 'application/json' },
          });
        }
      }
      const revoked = sessions.size;
      sessions.clear();
      persistSessions();
      return new Response(JSON.stringify({ ok: true, revoked }), { headers: { 'content-type': 'application/json' } });
    }

    // Local control route: `pair` mints fresh links through it without
    // restarting the service. Loopback plus the local control secret, or a
    // signed-in local dashboard session.
    if (url.pathname === '/api/pair/mint' && req.method === 'POST') {
      if (!isLocalControl(req)) {
        return new Response(JSON.stringify({ error: 'pairing links can only be minted from this machine' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        });
      }
      const active = currentSession(req);
      if (!cliControl(req)) {
        if (!active) {
          return new Response(JSON.stringify({ error: 'unauthorized' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (!(await csrfOk(req, active))) {
          return new Response(JSON.stringify({ error: 'csrf' }), {
            status: 403,
            headers: { 'content-type': 'application/json' },
          });
        }
      }
      return new Response(JSON.stringify(mintPairing()), { headers: { 'content-type': 'application/json' } });
    }

    if (url.pathname === '/login' && req.method === 'POST') {
      const now = ctx.runtime.system.now();
      const peer = peerOf(req);
      const entry = loginFailures.get(peer) ?? { count: 0, blockedUntil: 0 };
      if (now < entry.blockedUntil) {
        return html(stampTheme(loginPage('too many attempts, wait a moment'), req.headers.get('cookie')), 429);
      }
      const form = new URLSearchParams(await req.text());
      const candidate = form.get('token') ?? '';
      if (!hasAdminToken(config) || !verifyAdminToken(ctx.runtime, config, candidate)) {
        noteLoginFailure(peer, now);
        return html(stampTheme(loginPage('invalid token'), req.headers.get('cookie')), 401);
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
      cliControl(req) &&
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
      return new Response(JSON.stringify({ csrf: active.session.csrf, local: isLocalControl(req) }), {
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      });
    }

    try {
      const sessionResponse = await handleSessionApi(ctx, req, url, {
        entries: () => sessions.entries(),
        max: () => sessionMax(config),
        active: () => active,
        persist: persistSessions,
        trim: trimSessions,
        revokeWhere,
        revokeScope,
        revokeHost,
      });
      if (sessionResponse) return sessionResponse;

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
        const handled = await handleSettingsApi(ctx, req, url, {
          revokeAllSessions: () => revokeWhere(() => true),
        });
        if (handled) return handled;
        return handleApi(ctx, req, url, {
          reloadError: configLoader.error(),
          lastGood: configLoader.lastGood(),
          sessions: sessionHook,
          surface: remoteSurface(req) ?? 'local',
        });
      }
    } catch (e) {
      const mapped = controlErrorResponse(e);
      if (mapped) return mapped;
      throw e;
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
    if (TEXT_ASSET_EXTS.has(ext)) {
      let body = ctx.runtime.fs.readText(file);
      if (ext === '.html') body = stampTheme(body, req.headers.get('cookie'));
      return new Response(body, { headers });
    }
    return new Response(ctx.runtime.fs.readBinary(file), { headers });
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
  const setNew = ctx.flags.new === true || ctx.flags.new === 'true';
  const provided = typeof ctx.flags.new === 'string' && ctx.flags.new !== 'true' ? ctx.flags.new : args[0];
  const remove = ctx.flags.remove === true || ctx.flags.remove === 'true';
  const revokeSessions = ctx.flags['revoke-sessions'] === true || ctx.flags['revoke-sessions'] === 'true';

  if (remove) {
    clearDashboardToken(ctx);
    show(
      'pair token',
      [
        ['token', 'unset'],
        ['pairing', 'links still work'],
        ['sessions', revokeSessions ? 'revoking' : 'still valid; end them with --revoke-sessions'],
        ['next', 'ocproxy pair rotate'],
      ],
      ctx.opts,
      { token: null, prefix: null, removed: true },
    );
    if (revokeSessions) await revokeAllDashboardSessions(ctx, 'pair token');
    return;
  }

  if (setNew || provided !== undefined) {
    const minted = await controlOrFail(ctx, () => setDashboardToken(ctx, provided ?? null));
    if (ctx.opts.json) {
      print({ prefix: minted.prefix, token: minted.token, shown_once: minted.shown_once }, ctx.opts);
      if (revokeSessions) await revokeAllDashboardSessions(ctx, 'pair token');
      return;
    }
    show(
      'pair token',
      [
        ['prefix', minted.prefix ?? 'custom'],
        ['token', provided ? 'saved' : (minted.token ?? 'saved')],
        ['note', provided ? 'stored hash only' : 'shown once; only the hash is saved'],
        ['sessions', revokeSessions ? 'revoking' : 'still valid; end them with --revoke-sessions'],
        ['next', 'sign in on the dashboard, or ocproxy pair token --new'],
      ],
      ctx.opts,
    );
    if (!provided && minted.token) {
      print('  store it now: it is shown once and only the hash is saved', ctx.opts);
      await printTokenLinks(ctx, minted.token);
    }
    if (revokeSessions) await revokeAllDashboardSessions(ctx, 'pair token');
    return;
  }

  const status = dashboardTokenStatus(ctx);
  show(
    'pair token',
    [
      ['current', status.configured ? (status.prefix ?? '-') : 'unset'],
      ['stored', 'hash only'],
      ['next', 'ocproxy pair token --new'],
      ['or', 'ocproxy pair rotate'],
    ],
    ctx.opts,
    { prefix: status.prefix, set: status.configured },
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
