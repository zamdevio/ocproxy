import { MISS } from './miss';
import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockEgress<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/egress' && method === 'GET') {
    const list = mockDb.config.egress.filter((u: string) => u !== 'direct');
    return { egress: list, mode: list.length ? 'allowlist' : 'direct' } as unknown as T;
  }
  if (path === '/api/egress' && method === 'POST') {
    if (body.reset) {
      mockDb.config.egress = [];
      return { ok: true, egress: [], mode: 'direct' } as unknown as T;
    }
    if (body.replace?.from && body.replace?.to) {
      const idx = mockDb.config.egress.indexOf(body.replace.from);
      if (idx < 0) throw new Error('url not found');
      mockDb.config.egress[idx] = body.replace.to;
      return { ok: true, egress: mockDb.config.egress, mode: 'allowlist' } as unknown as T;
    }
    const added = (body.url ?? '').trim();
    if (!added) throw new Error('url required');
    if (mockDb.config.egress.includes(added)) throw new Error('already present');
    mockDb.config.egress.push(added);
    return { ok: true, egress: mockDb.config.egress, mode: 'allowlist' } as unknown as T;
  }
  if (path.startsWith('/api/egress?') && method === 'DELETE') {
    const urlObj = new URL(`http://localhost${path}`);
    const removed = urlObj.searchParams.get('url') ?? '';
    mockDb.config.egress = mockDb.config.egress.filter((u: string) => u !== removed);
    const list = mockDb.config.egress;
    return { ok: true, egress: list, mode: list.length ? 'allowlist' : 'direct' } as unknown as T;
  }
  if (path === '/api/egress/probe' && method === 'POST') {
    const targets = body.url ? [body.url] : mockDb.config.egress.length ? mockDb.config.egress : ['direct'];
    return {
      ok: true,
      probes: targets.map((name: string) => ({
        name,
        reachable: true,
        status: 200,
        latency_ms: 45,
      })),
    } as unknown as T;
  }

  throw MISS;
}
