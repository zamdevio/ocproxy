import {
  type Config,
  type ConfigLoader,
  collectCorsOrigins,
  createConfigLoader,
  dataPlaneCorsHeaders,
  isExpired,
  loadConfig,
  verifyPreviousToken,
  verifyToken,
} from '@ocproxy/core';
import { createProxyHandler, routeProtocol, routeUpstreamPath } from '@ocproxy/proxy';
import { createDashboardHandler } from './commands/ui';
import { applyStorageRetention } from './control/storage';
import { nodeInfoPayload } from './nodes/info';
import { healthHeaders } from './service/side';
import { needsLoopbackCompanion } from './tailnet';
import type { CliContext } from './types';

/**
 * Unified server: one port, three surfaces.
 *
 * - `/` (and SPA assets) — the dashboard, paired via `ocproxy pair`.
 * - `/api/*`, `/login`, `/metrics` — dashboard admin routes (session-protected).
 * - `/openai/v1/*`, `/v1/*`, `/anthropic/v1/*`, `/gemini|google/v1beta/*`,
 *   and `/:upstream/<format>/*` — the provider data plane (client tokens),
 *   including provider-first mesh hops to registered nodes.
 */
function bearerToken(req: Request): string {
  const auth = req.headers.get('authorization') ?? '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? '';
}

function nodeSessionAuthorized(req: Request, ctx: CliContext, loader: ConfigLoader): boolean {
  const presented = bearerToken(req);
  if (!presented) return false;
  let cfg: Config;
  try {
    cfg = loader.load();
  } catch {
    return false;
  }
  const now = ctx.runtime.system.now();
  for (const client of Object.values(cfg.clients ?? {})) {
    if (client.node_link !== true) continue;
    if (isExpired(now, client.expires_at)) continue;
    if (verifyToken(ctx.runtime.crypto, presented, client, now)) return true;
    if (verifyPreviousToken(ctx.runtime.crypto, presented, client, now)) return true;
  }
  return false;
}

export function createUnifiedHandler(ctx: CliContext): (req: Request) => Promise<Response> {
  // One shared loader: routing, the dashboard and the data plane all agree on
  // the same config, and a bad edit keeps every surface on the last good one.
  const configLoader = createConfigLoader(ctx.configFile, ctx.runtime);
  const nodesPath = ctx.runtime.path.join(ctx.paths.data, 'nodes.json');
  const proxy = createProxyHandler({
    configPath: ctx.configFile,
    runtime: ctx.runtime,
    configLoader,
    nodesPath,
  });
  const dashboard = createDashboardHandler(ctx, configLoader);

  const isDataPlane = (pathname: string, config: Config): boolean =>
    routeProtocol(pathname) !== null || routeUpstreamPath(pathname, config) !== null;

  const corsHeaders = (req: Request): Record<string, string> => {
    let cfg: Config | null = null;
    try {
      cfg = configLoader.load();
    } catch {
      /* fall through */
    }
    return dataPlaneCorsHeaders(req, collectCorsOrigins(cfg, ctx.runtime.system.env('OC_PROXY_CORS_ORIGINS')));
  };

  const withCors = (req: Request, res: Response): Response => {
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(corsHeaders(req))) headers.set(k, v);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);

    let dataPlane = routeProtocol(url.pathname) !== null;
    if (!dataPlane && url.pathname !== '/health' && url.pathname !== '/api/node-info') {
      try {
        dataPlane = isDataPlane(url.pathname, configLoader.load());
      } catch {
        /* never-valid config: let the dashboard surface it */
      }
    }
    const corsAllowed = url.pathname === '/health' || url.pathname === '/api/node-info' || dataPlane;

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsAllowed ? corsHeaders(req) : undefined });
    }

    if (url.pathname === '/health') {
      return withCors(req, new Response(JSON.stringify({ ok: true }), { headers: healthHeaders() }));
    }

    // host_id is public for primary `nodes probe`; hostname and user need a node-session token.
    if (req.method === 'GET' && url.pathname === '/api/node-info') {
      const full = nodeInfoPayload(ctx.runtime);
      const body = nodeSessionAuthorized(req, ctx, configLoader) ? full : { host_id: full.host_id };
      return withCors(
        req,
        new Response(JSON.stringify(body), {
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        }),
      );
    }

    const res = await (dataPlane ? proxy(req) : dashboard(req));
    return corsAllowed ? withCors(req, res) : res;
  };
}

export function listen(ctx: CliContext): { port: number; host: string; stop: () => void | Promise<void> } {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  try {
    applyStorageRetention(ctx);
  } catch {
    /* retention must not block the listener */
  }
  const port = Number(ctx.flags.port ?? cfg.port);
  const host = String(ctx.flags.host ?? cfg.host);
  const fetch = createUnifiedHandler(ctx);
  const primary = ctx.runtime.server.serve({ port, host, fetch });
  let loopback: { stop(): void | Promise<void> } | null = null;
  if (needsLoopbackCompanion(host)) {
    try {
      loopback = ctx.runtime.server.serve({ port, host: '127.0.0.1', fetch });
    } catch (e) {
      void primary.stop();
      throw e;
    }
  }
  return {
    port,
    host,
    stop: async () => {
      await loopback?.stop();
      await primary.stop();
    },
  };
}
