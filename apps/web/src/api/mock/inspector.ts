import { MISS } from './miss';
import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockInspector<T>({ path, method, body }: MockRequest): T {
  if (path.startsWith('/api/models') && method === 'GET') {
    if (path.includes('rich=1')) {
      return {
        upstreams: Object.entries(mockDb.config.models ?? {}).map(([name, ids]) => ({
          name,
          models: ((ids as string[]) ?? []).map((id) => ({ id })),
        })),
      } as unknown as T;
    }
    if (path.includes('mesh=1')) {
      const entries = Object.entries(mockDb.config.models ?? {}).flatMap(([upstream, ids]) =>
        ((ids as string[]) ?? []).map((modelId) => ({
          providerType: upstream,
          modelId,
          backends: [{ kind: 'local', upstream }],
        })),
      );
      return {
        at: Date.now(),
        stale: false,
        entries,
        nodes: [],
        upstreams: [],
      } as unknown as T;
    }
    return { models: mockDb.config.models } as unknown as T;
  }
  if (path === '/api/usage' && method === 'GET') {
    return mockDb.config.usage as unknown as T;
  }

  if (path === '/api/inspector' && method === 'GET') {
    return {
      traces: mockDb.config.inspector,
      enabled: mockDb.config.storage?.inspector?.enabled === true,
    } as unknown as T;
  }
  if (path === '/api/inspector' && method === 'DELETE') {
    const removed = mockDb.config.inspector.length;
    mockDb.config.inspector = [];
    return { ok: true, removed, media: 'cleared' } as unknown as T;
  }
  if (path === '/api/inspector/replay' && method === 'POST') {
    const { id } = body;
    const trace = mockDb.config.inspector.find((t) => t.id === id) || mockDb.config.inspector[0];
    if (!trace) throw new Error(`no trace ${id}`);
    return {
      ok: true,
      id: trace.id,
      status: 200,
      ms: trace.latency_ms,
      url: 'https://mock.upstream/v1/chat/completions',
      reply: JSON.stringify({ choices: [{ message: { content: trace.response } }] }),
    } as unknown as T;
  }

  throw MISS;
}
