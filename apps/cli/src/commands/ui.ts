import {
  createConfigStore,
  hasAdminToken,
  loadConfig,
  mintAdminToken,
  readUsage,
  verifyAdminToken,
} from '@ocproxy/core';
import {
  type PairingRecord,
  clearPairingRecord,
  isPairingExpired,
  readPairingRecord,
  verifyPairingHash,
} from '@ocproxy/core';
import { fail, ok, print } from '../output';
import { isRunning, readService, serviceStatus, startService, stopService } from '../services';
import type { CliContext } from '../types';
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

interface Session {
  csrf: string;
  created: number;
  seen: number;
}

interface PairingState {
  record: PairingRecord;
  used: boolean;
}

function webDist(ctx: CliContext): string | null {
  const candidates = [
    ctx.runtime.path.resolve(import.meta.dir, '..', 'dist', 'web'),
    ctx.runtime.path.resolve(import.meta.dir, '..', '..', '..', 'web', 'dist'),
    ctx.runtime.path.join(ctx.runtime.system.cwd(), 'apps', 'web', 'dist'),
  ];
  for (const candidate of candidates) {
    if (ctx.runtime.fs.statKind(ctx.runtime.path.join(candidate, 'index.html')) === 'file') return candidate;
  }
  return null;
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

function html(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

function loginPage(error = ''): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ocproxy login</title>
<style>
:root{color-scheme:dark light}body{font:15px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#0b0b0c;color:#eee}
form{width:min(360px,90vw);display:grid;gap:12px;padding:24px;border:1px solid #26262a;border-radius:12px;background:#141416}
h1{margin:0;font-size:18px}input,button{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid #333;background:#0f0f11;color:#eee}
button{cursor:pointer;background:#eee;color:#111;border:0;font-weight:600}.err{color:#f87171;min-height:1.5em}
</style></head>
<body><form method="post" action="/login">
<h1>ocproxy</h1>
<p>Pair with the dashboard: run <code>ocproxy pair</code> and open the printed
link (five minutes, single use), or paste a dashboard token.</p>
<input name="token" type="password" autofocus autocomplete="current-password" placeholder="token">
<button type="submit">Sign in</button>
<p class="err">${error}</p>
</form></body></html>`;
}

export async function uiServeCommand(ctx: CliContext): Promise<void> {
  const config = loadConfig(ctx.configFile, ctx.runtime);
  const hasToken = hasAdminToken(config);

  // Load the ephemeral pairing secret and delete the file immediately: the
  // hash lives only in this process's memory, so a restart invalidates every
  // printed link until `pair` mints a new one.
  let pairing: PairingState | null = null;
  const record = readPairingRecord(ctx.runtime, ctx.paths);
  if (record) {
    clearPairingRecord(ctx.runtime, ctx.paths);
    if (!isPairingExpired(ctx.runtime, record)) pairing = { record, used: false };
  }
  if (!hasToken && !pairing) {
    fail('nothing to pair with: run `ocproxy pair` first (or set a dashboard token)', ctx.opts);
  }
  const root = webDist(ctx);
  if (!root) fail('web assets missing: run `pnpm web:build`', ctx.opts);

  const port = Number(ctx.flags.port ?? config.ui?.port ?? 7411);
  const host = String(ctx.flags.host ?? '127.0.0.1');
  const ttlMs = config.ui?.session_ttl_ms ?? 12 * 60 * 60 * 1000;
  const sessions = new Map<string, Session>();
  const loginFailures = new Map<string, { count: number; blockedUntil: number }>();
  const peerOf = (req: Request) => req.headers.get('x-ocproxy-peer') ?? 'local';

  const secureCookie = (req: Request) =>
    req.headers.get('x-forwarded-proto') === 'https' || new URL(req.url).protocol === 'https:';

  const cookie = (req: Request, name: string, value: string, options: { httpOnly?: boolean; maxAge?: number } = {}) => {
    const parts = [
      `${name}=${encodeURIComponent(value)}`,
      'Path=/',
      'SameSite=Strict',
      `Max-Age=${options.maxAge ?? Math.floor(ttlMs / 1000)}`,
    ];
    if (options.httpOnly !== false) parts.push('HttpOnly');
    if (secureCookie(req)) parts.push('Secure');
    return parts.join('; ');
  };

  function currentSession(req: Request): { id: string; session: Session } | null {
    const id = parseCookies(req.headers.get('cookie')).ocproxy_session;
    if (!id) return null;
    const session = sessions.get(id);
    if (!session) return null;
    const now = ctx.runtime.system.now();
    if (now - session.seen > ttlMs || now - session.created > ttlMs * 8) {
      sessions.delete(id);
      return null;
    }
    session.seen = now;
    return { id, session };
  }

  function createSession(req: Request): string {
    const id = ctx.runtime.crypto.randomToken(24);
    const now = ctx.runtime.system.now();
    sessions.set(id, { csrf: ctx.runtime.crypto.randomToken(18), created: now, seen: now });
    return cookie(req, 'ocproxy_session', id, { httpOnly: true });
  }

  ctx.runtime.server.serve({
    port,
    host,
    async fetch(req) {
      const url = new URL(req.url);

      if (url.pathname === '/health') {
        return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
      }

      if (url.pathname === '/login' && req.method === 'GET') {
        return html(loginPage());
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
        if (!verifyAdminToken(ctx.runtime, config, candidate)) {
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

      // Convenience: ?token= signs in and is stripped from the URL.
      if (url.searchParams.has('token') && req.method === 'GET') {
        if (verifyAdminToken(ctx.runtime, config, url.searchParams.get('token') ?? '')) {
          url.searchParams.delete('token');
          return new Response(null, {
            status: 302,
            headers: { location: `${url.pathname}${url.search}`, 'set-cookie': createSession(req) },
          });
        }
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
      if (!active) {
        if (url.pathname.startsWith('/api/')) {
          return new Response(JSON.stringify({ error: 'unauthorized' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(null, { status: 302, headers: { location: '/login' } });
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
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
        sessions.delete(active.id);
        return new Response(null, {
          status: 302,
          headers: { location: '/login', 'set-cookie': cookie(req, 'ocproxy_session', '', { maxAge: 0 }) },
        });
      }

      if (url.pathname === '/api/session') {
        return new Response(JSON.stringify({ csrf: active.session.csrf }), {
          headers: { 'content-type': 'application/json' },
        });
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
        return handleApi(ctx, req, url);
      }

      const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
      let file = ctx.runtime.path.join(root as string, rel);
      if (ctx.runtime.fs.statKind(file) !== 'file') file = ctx.runtime.path.join(root as string, 'index.html');
      const ext = ctx.runtime.path.extname(file);
      return new Response(ctx.runtime.fs.readText(file), {
        headers: { 'content-type': CONTENT_TYPES[ext] ?? 'application/octet-stream' },
      });
    },
  });
  ok(`dashboard on http://${host}:${port}`, ctx.opts);
}

/** First run (or an emptied token): mint one and return the plaintext once. */
export function ensureUiToken(ctx: CliContext): string | null {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  if (hasAdminToken(store.read())) return null;
  const minted = mintAdminToken(ctx.runtime);
  store.update((draft) => {
    draft.ui = { ...draft.ui, token_hash: minted.token_hash, token_prefix: minted.token_prefix };
    if (draft.ui) draft.ui.token = undefined;
  });
  return minted.token;
}

export async function uiTokenCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'show';
  const store = createConfigStore(ctx.configFile, ctx.runtime);

  if (sub === 'set') {
    const provided = args[1];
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
    ok('dashboard token saved', ctx.opts);
    if (!provided) {
      print(token, ctx.opts);
      print('  store it now: it is shown once and only the hash is saved', ctx.opts);
    }
    print('  restart the dashboard: ocproxy ui stop && ocproxy ui', ctx.opts);
    return;
  }
  if (sub === 'show') {
    const ui = store.read().ui;
    if (!hasAdminToken(store.read())) {
      const minted = mintAdminToken(ctx.runtime);
      store.update((draft) => {
        draft.ui = { ...draft.ui, token_hash: minted.token_hash, token_prefix: minted.token_prefix };
        if (draft.ui) draft.ui.token = undefined;
      });
      ok('generated dashboard token', ctx.opts);
      print(minted.token, ctx.opts);
      print('  store it now: it is shown once and only the hash is saved', ctx.opts);
      return;
    }
    print(
      `${ui?.token_prefix ?? (ui?.token ? 'legacy' : '-')}…  (prefix only; the full token is shown once when created)`,
      ctx.opts,
    );
    return;
  }
  if (sub === 'remove') {
    store.update((draft) => {
      if (draft.ui) {
        draft.ui.token_hash = undefined;
        draft.ui.token_prefix = undefined;
        draft.ui.token = undefined;
      }
    });
    ok('dashboard token removed', ctx.opts);
    return;
  }
  fail(`ui token ${sub}: unknown subcommand`, ctx.opts);
}

export async function uiCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'start';
  if (sub === 'start') {
    const created = ensureUiToken(ctx);
    if (created) {
      ok('generated dashboard token', ctx.opts);
      print(created, ctx.opts);
      print('  store it now: it is shown once and only the hash is saved', ctx.opts);
    }
    await startService(ctx, 'ui', {
      entryArgs: ['__ui-serve'],
      preferredPort: Number(ctx.flags.port ?? 7411),
      host: String(ctx.flags.host ?? '127.0.0.1'),
      foreground: Boolean(ctx.flags.fg ?? ctx.flags.foreground),
      foregroundRun: () => uiServeCommand(ctx),
    });
    return;
  }
  if (sub === 'status') return serviceStatus(ctx, 'ui');
  if (sub === 'stop') {
    await stopService(ctx, 'ui');
    clearPairingRecord(ctx.runtime, ctx.paths);
    return;
  }
  if (sub === 'logout') {
    await stopService(ctx, 'ui');
    clearPairingRecord(ctx.runtime, ctx.paths);
    ok('dashboard sessions are dropped when the ui stops', ctx.opts);
    return;
  }
  if (sub === 'token') return uiTokenCommand(ctx, args.slice(1));
  if (sub === 'attach') {
    const record = readService(ctx, 'ui');
    if (!isRunning(ctx, record)) fail('ui is not running', ctx.opts);
    ok(`ui running (pid ${record.pid}) on http://${record.host}:${record.port}`, ctx.opts);
    return;
  }
  fail(`ui ${sub}: planned, not implemented yet`, ctx.opts);
}
