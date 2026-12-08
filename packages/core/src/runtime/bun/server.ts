import type { RuntimeServerPort } from '../contracts';
import { portAvailable } from '../shared/port';

export const bunServerRuntime: RuntimeServerPort = {
  isPortAvailable: (port, host) => portAvailable(port, host),
  serve({ port, host, fetch }) {
    const server = Bun.serve({
      port,
      hostname: host,
      fetch: (req, srv) => {
        const headers = new Headers(req.headers);
        headers.set('x-ocproxy-peer', srv.requestIP(req)?.address ?? 'unknown');
        return fetch(new Request(req, { headers }));
      },
      // No idle timeout: SSE responses can stay open for a long time.
      idleTimeout: 0,
    });
    return {
      url: `http://${host}:${server.port}`,
      stop: () => server.stop(true),
    };
  },
};
