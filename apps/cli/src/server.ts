import { type Config, type ConfigLoader, createConfigLoader, loadConfig } from '@ocproxy/core';
import { createGatewayHandler, createProxyHandler, routeProtocol, routeUpstreamPath } from '@ocproxy/proxy';
import { createDashboardHandler } from './commands/ui';
import { nodeInfoPayload } from './node-info';
import type { CliContext } from './types';

/**
 * Unified server: one port, four surfaces.
 *
 * - `/` (and SPA assets) — the dashboard, paired via `ocproxy pair`.
 * - `/api/*`, `/login`, `/metrics` — dashboard admin routes (session-protected).
 * - `/openai/v1/*`, `/v1/*`, `/anthropic/v1/*`, `/gemini|google/v1beta/*`,
 *   and `/:upstream/<format>/*` — the provider data plane (client tokens).
 * - `/gateway/*` — node pool (gateway-scoped client tokens) → worker :7410 URLs.
 */
export function createUnifiedHandler(ctx: CliContext): (req: Request) => Promise<Response> {
  // One shared loader: routing, the dashboard and the data plane all agree on
  // the same config, and a bad edit keeps every surface on the last good one.
  const configLoader = createConfigLoader(ctx.configFile, ctx.runtime);
  const proxy = createProxyHandler({ configPath: ctx.configFile, runtime: ctx.runtime, configLoader });
  const dashboard = createDashboardHandler(ctx, configLoader);
  const nodesPath = ctx.runtime.path.join(ctx.paths.data, 'nodes.json');
  const gateway = createGatewayHandler({
    runtime: ctx.runtime,
    configPath: ctx.configFile,
    nodesPath,
    prefix: '/gateway',
  });

  const isDataPlane = (pathname: string, config: Config): boolean =>
    routeProtocol(pathname) !== null || routeUpstreamPath(pathname, config) !== null;

  const isGateway = (pathname: string): boolean => pathname === '/gateway' || pathname.startsWith('/gateway/');

  const corsHeaders = (req: Request): Record<string, string> => {
    const origin = req.headers.get('origin');
    // Mirror the data-plane policy: empty allow-list means "any origin".
    let allowed: string[] = [];
    try {
      const cfg = configLoader.load();
      if (Array.isArray(cfg.cors_origins)) allowed = cfg.cors_origins;
    } catch {
      /* fall through */
    }
    const env = ctx.runtime.system.env('OC_PROXY_CORS_ORIGINS');
    if (env) {
      for (const part of String(env).split(',')) {
        const v = part.trim();
        if (v) allowed.push(v);
      }
    }
    const headers: Record<string, string> = {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-API-Key, X-Requested-With, Accept, Origin',
      'Access-Control-Max-Age': '86400',
      'Access-Control-Expose-Headers': 'retry-after, Retry-After',
    };
    let allowOrigin = '';
    if (allowed.length === 0) {
      allowOrigin = origin ?? '*';
    } else if (origin && allowed.some((item) => item === '*' || item === origin)) {
      allowOrigin = origin;
    } else if (allowed.includes('*')) {
      allowOrigin = '*';
    }
    if (allowOrigin) headers['Access-Control-Allow-Origin'] = allowOrigin;
    if (allowOrigin && allowOrigin !== '*') headers.Vary = 'Origin';
    return headers;
  };

  const withCors = (req: Request, res: Response): Response => {
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(corsHeaders(req))) headers.set(k, v);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(req) });
    }

    if (url.pathname === '/health') {
      return withCors(
        req,
        new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } }),
      );
    }

    // Compact host fingerprint for primary `nodes probe` (no session required).
    if (req.method === 'GET' && url.pathname === '/api/node-info') {
      return withCors(
        req,
        new Response(JSON.stringify(nodeInfoPayload(ctx.runtime)), {
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        }),
      );
    }

    if (isGateway(url.pathname)) {
      let gatewayEnabled = true;
      try {
        gatewayEnabled = configLoader.load().gateway?.enabled !== false;
      } catch {
        /* never-valid config: treat as enabled so mount still answers */
      }
      if (!gatewayEnabled) {
        return withCors(
          req,
          new Response(JSON.stringify({ error: 'not found', reason: 'gateway off' }), {
            status: 404,
            headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          }),
        );
      }
      return withCors(req, await gateway(req));
    }

    let dataPlane = routeProtocol(url.pathname) !== null;
    if (!dataPlane) {
      try {
        dataPlane = isDataPlane(url.pathname, configLoader.load());
      } catch {
        /* never-valid config: let the dashboard surface it */
      }
    }
    const res = await (dataPlane ? proxy(req) : dashboard(req));
    return withCors(req, res);
  };
}

export function listen(ctx: CliContext): { port: number; host: string; stop: () => void | Promise<void> } {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  const port = Number(ctx.flags.port ?? cfg.port);
  const host = String(ctx.flags.host ?? cfg.host);
  const handle = ctx.runtime.server.serve({ port, host, fetch: createUnifiedHandler(ctx) });
  return { port, host, stop: () => handle.stop() };
}
