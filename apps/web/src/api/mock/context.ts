import { MISS } from './miss';
import { CONTEXT_STRATEGIES, mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockContext<T>({ path, method, body }: MockRequest): T {
  if (path.startsWith('/api/context?token=')) {
    const name = decodeURIComponent(path.slice('/api/context?token='.length));
    const client = mockDb.config.clients[name] as any;
    if (!client) throw new Error(`token '${name}' not found`);
    if (method === 'POST') {
      const override = { ...(client.context ?? {}) };
      for (const [key, value] of Object.entries(body)) {
        if (value === null) delete override[key];
        else override[key] = value;
      }
      client.context = Object.keys(override).length ? override : undefined;
    }
    if (method === 'DELETE') client.context = undefined;
    const { configured: _c, strategies: _s, overrides: _o, ...global } = mockDb.config.contextBudget;
    const override = client.context ?? {};
    return {
      ok: true,
      token: name,
      override,
      effective: { ...global, ...override },
      strategies: CONTEXT_STRATEGIES,
    } as T;
  }
  const mockOverrides = () =>
    Object.entries(mockDb.config.clients)
      .filter(([, client]: [string, any]) => client.context)
      .map(([token, client]: [string, any]) => ({ token, override: client.context }));
  if (path === '/api/context' && method === 'GET') {
    return { ...mockDb.config.contextBudget, overrides: mockOverrides() } as unknown as T;
  }
  if (path === '/api/context' && method === 'POST') {
    if (body.strategy !== undefined && !CONTEXT_STRATEGIES.includes(body.strategy)) {
      throw new Error(`strategy must be ${CONTEXT_STRATEGIES.join(', ')}`);
    }
    Object.assign(mockDb.config.contextBudget, body, { configured: true });
    return { ok: true, ...mockDb.config.contextBudget, overrides: mockOverrides() } as unknown as T;
  }
  if (path === '/api/context' && method === 'DELETE') {
    mockDb.config.contextBudget = {
      configured: false,
      enabled: false,
      strategy: 'passthrough',
      max_tokens: null,
      reserve_output: 1024,
      safety_margin: 256,
      keep_turns: 3,
      keep_tail: 8,
      strategies: CONTEXT_STRATEGIES,
    };
    return { ok: true, ...mockDb.config.contextBudget, overrides: mockOverrides() } as unknown as T;
  }

  throw MISS;
}
