import { MISS } from './miss';
import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockConfig<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/status' && method === 'GET') {
    return {
      ...mockDb.status,
      port: mockDb.config.port,
      reload_error: mockDb.config._reload_error ?? null,
    } as unknown as T;
  }

  if (path === '/api/config' && method === 'GET') {
    const cfgRedacted = {
      port: mockDb.config.port,
      host: mockDb.config.host,
      metrics: mockDb.config.metrics,
      session_ttl_ms: mockDb.config.session_ttl_ms,
      _reload_error: mockDb.config._reload_error,
      egress: mockDb.config.egress,
      clients: mockDb.config.clients,
    };
    return cfgRedacted as unknown as T;
  }

  throw MISS;
}
