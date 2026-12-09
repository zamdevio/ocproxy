import { type Config, loadConfig } from '@ocproxy/core';
import { createProxyHandler, routeProtocol, routeUpstreamPath } from '@ocproxy/proxy';
import { createDashboardHandler } from './commands/ui';
import type { CliContext } from './types';

/**
 * Unified server: one port, three surfaces.
 *
 * - `/` (and SPA assets) — the dashboard, paired via `ocproxy pair`.
 * - `/api/*`, `/login`, `/metrics` — dashboard admin routes (session-protected).
 * - `/openai/v1/*`, `/v1/*`, `/anthropic/v1/*`, `/gemini|google/v1beta/*`,
 *   and `/:upstream/<format>/*` — the provider data plane (client tokens).
 *
 * The gateway keeps its own port; everything else lives here.
 */
export function createUnifiedHandler(ctx: CliContext): (req: Request) => Promise<Response> {
  const proxy = createProxyHandler({ configPath: ctx.configFile, runtime: ctx.runtime });
  const dashboard = createDashboardHandler(ctx);

  const isDataPlane = (pathname: string, config: Config): boolean =>
    routeProtocol(pathname) !== null || routeUpstreamPath(pathname, config) !== null;

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);

    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
    }

    let dataPlane = routeProtocol(url.pathname) !== null;
    if (!dataPlane) {
      try {
        dataPlane = isDataPlane(url.pathname, loadConfig(ctx.configFile, ctx.runtime));
      } catch {
        /* invalid config: let the dashboard surface it */
      }
    }
    return dataPlane ? proxy(req) : dashboard(req);
  };
}

export function listen(ctx: CliContext): { port: number; host: string; stop: () => void | Promise<void> } {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  const port = Number(ctx.flags.port ?? cfg.port);
  const host = String(ctx.flags.host ?? cfg.host);
  const handle = ctx.runtime.server.serve({ port, host, fetch: createUnifiedHandler(ctx) });
  return { port, host, stop: () => handle.stop() };
}
