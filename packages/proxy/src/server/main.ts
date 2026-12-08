import type { RuntimeAdapters } from '@ocproxy/core';
import { createProxyHandler } from '../handler';

export interface ServerOpts {
  port: number;
  host: string;
  configPath: string;
  runtime: RuntimeAdapters;
}

export function startServer(opts: ServerOpts) {
  const handle = createProxyHandler({ configPath: opts.configPath, runtime: opts.runtime });
  return opts.runtime.server.serve({ port: opts.port, host: opts.host, fetch: handle });
}
