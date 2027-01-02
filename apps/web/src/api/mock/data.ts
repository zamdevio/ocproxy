import { MISS } from './miss';
import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockData<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/export' && method === 'GET') {
    return {
      exported_at: new Date().toISOString(),
      version: mockDb.status.version,
      config: mockDb.config,
    } as unknown as T;
  }

  if (path === '/api/import' && method === 'POST') {
    const incoming = (body.config ?? {}) as Record<string, unknown>;
    const changed = Object.keys(incoming).filter(
      (key) => JSON.stringify(incoming[key]) !== JSON.stringify((mockDb.config as Record<string, unknown>)[key]),
    );
    const kept = JSON.stringify(incoming).includes('"***"') ? ['clients.default.token_hash'] : [];
    if (!body.dry_run) {
      for (const key of changed) {
        if (!JSON.stringify(incoming[key]).includes('"***"')) {
          (mockDb.config as Record<string, unknown>)[key] = incoming[key];
        }
      }
    }
    return { ok: true, dry_run: Boolean(body.dry_run), merged: !body.replace, changed, kept } as unknown as T;
  }

  if (path.startsWith('/api/models') && method === 'GET') {
    const urlObj = new URL(`http://localhost${path}`);
    if (urlObj.searchParams.has('rich')) {
      return {
        upstreams: mockDb.config.upstreams.map((u: any) => ({
          name: u.name,
          type: u.cfg?.type ?? 'openai-compatible',
          enabled: u.cfg?.enabled !== false,
          source: 'cache',
          models: (mockDb.config.models[u.name] ?? []).map((id: string) => ({ id })),
        })),
      } as unknown as T;
    }
    if (urlObj.searchParams.has('mesh')) {
      const entries: Array<{
        providerType: string;
        modelId: string;
        backends: Array<{ kind: 'local'; upstream: string }>;
      }> = [];
      for (const u of mockDb.config.upstreams as any[]) {
        if (u.cfg?.enabled === false) continue;
        for (const modelId of mockDb.config.models[u.name] ?? []) {
          entries.push({
            providerType: u.cfg?.type ?? 'openai-compatible',
            modelId,
            backends: [{ kind: 'local', upstream: u.name }],
          });
        }
      }
      return {
        at: Date.now(),
        stale: false,
        entries,
        nodes: [],
        upstreams: mockDb.config.upstreams,
      } as unknown as T;
    }
    return { models: mockDb.config.models } as unknown as T;
  }

  const logMatch = path.match(/^\/api\/logs(?:\?name=([^&]+))?$/);
  if (logMatch && method === 'DELETE') {
    const name = logMatch[1] ? decodeURIComponent(logMatch[1]) : 'proxy';
    mockDb.config.logs[name] = [];
    return { ok: true, cleared: [name] } as unknown as T;
  }
  if (path.startsWith('/api/logs') && method === 'GET') {
    const urlObj = new URL(`http://localhost${path}`);
    const name = urlObj.searchParams.get('name') || 'proxy';
    const lines = mockDb.config.logs[name] || ['[INFO] no logs available'];
    return { name, lines } as unknown as T;
  }

  if (path === '/api/service' && method === 'POST') {
    const { name, action } = body;
    if (action !== 'stop' && action !== 'restart') {
      throw new Error('action must be stop or restart');
    }
    const srv = mockDb.status.services.find((s) => s.name === name);
    if (srv) {
      srv.running = action === 'restart';
      srv.pid = srv.running ? Math.floor(10000 + Math.random() * 50000) : null;
      srv.port = srv.running ? (name === 'proxy' ? 7410 : 7411) : null;
    }
    return { ok: true, action } as unknown as T;
  }

  throw MISS;
}
