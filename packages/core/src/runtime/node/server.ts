import http from 'node:http';
import { Readable } from 'node:stream';
import type { RuntimeServerPort } from '../contracts';
import { portAvailable } from '../shared/port';

export const nodeServerRuntime: RuntimeServerPort = {
  isPortAvailable: (port, host) => portAvailable(port, host),
  serve({ port, host, fetch }) {
    const server = http.createServer(async (req, res) => {
      const controller = new AbortController();
      // `req` emits 'close' once its body has been fully read on Node, which
      // would abort every upstream fetch before it starts. Abort only on a
      // client abort or an incomplete response close instead.
      req.on('aborted', () => controller.abort());
      res.on('close', () => {
        if (!res.writableEnded) controller.abort();
      });
      try {
        const url = `http://${req.headers.host ?? `${host}:${port}`}${req.url ?? '/'}`;
        const headers = new Headers();
        headers.set('x-ocproxy-peer', req.socket.remoteAddress ?? 'unknown');
        for (const [key, value] of Object.entries(req.headers)) {
          if (key.toLowerCase() === 'x-ocproxy-peer') continue;
          if (value === undefined) continue;
          headers.set(key, Array.isArray(value) ? value.join(', ') : value);
        }
        const method = req.method ?? 'GET';
        const body = method === 'GET' || method === 'HEAD' ? undefined : (Readable.toWeb(req) as ReadableStream);
        const request = new Request(url, {
          method,
          headers,
          body,
          signal: controller.signal,
          duplex: 'half',
        } as RequestInit);
        const response = await fetch(request);
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        if (response.body) {
          Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
        } else {
          res.end();
        }
      } catch {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ error: 'Internal proxy error' }));
        } else {
          res.end();
        }
      }
    });
    server.listen(port, host);
    return {
      url: `http://${host}:${port}`,
      stop: () =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    };
  },
};
