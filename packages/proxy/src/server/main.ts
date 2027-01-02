import { type RuntimeAdapters, collectCorsOrigins, dataPlaneCorsHeaders, loadConfig } from '@ocproxy/core';
import { createProxyHandler } from '../handler';

export interface ServerOpts {
  port: number;
  host: string;
  configPath: string;
  runtime: RuntimeAdapters;
}

export function startServer(opts: ServerOpts) {
  const proxy = createProxyHandler({ configPath: opts.configPath, runtime: opts.runtime });
  const corsHeaders = (req: Request): Record<string, string> => {
    let cfg = null;
    try {
      cfg = loadConfig(opts.configPath, opts.runtime);
    } catch {
      /* fall through */
    }
    return dataPlaneCorsHeaders(req, collectCorsOrigins(cfg, opts.runtime.system.env('OC_PROXY_CORS_ORIGINS')));
  };
  const handle = async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(req) });
    }
    const res = await proxy(req);
    const headers = new Headers(res.headers);
    for (const [key, value] of Object.entries(corsHeaders(req))) headers.set(key, value);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };
  return opts.runtime.server.serve({ port: opts.port, host: opts.host, fetch: handle });
}
