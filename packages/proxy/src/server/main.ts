import http from 'node:http';
import { handleRequest } from '../handler';

export interface ServerOpts {
  port: number;
  host: string;
  configPath: string;
}

export function startServer(opts: ServerOpts): http.Server {
  const server = http.createServer((req, res) => {
    handleRequest(req, res, opts.configPath).catch((e) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal proxy error' }));
      } else {
        res.end();
      }
      // eslint-disable-next-line no-console
      console.error(e);
    });
  });
  server.listen(opts.port, opts.host, () => {
    // eslint-disable-next-line no-console
    console.log(`[ocproxy] listening on http://${opts.host}:${opts.port}`);
  });
  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return server;
}
