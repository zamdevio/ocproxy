import { MISS } from './miss';
import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockSessions<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/sessions' && method === 'GET') {
    return { sessions: mockDb.sessions, max: mockDb.sessionMax, presets: [3, 5, 10, 20] } as unknown as T;
  }
  if (path === '/api/sessions/limit' && method === 'POST') {
    mockDb.sessionMax = Number(body.max);
    return { ok: true, max: mockDb.sessionMax } as unknown as T;
  }
  if (path === '/api/sessions/revoke-surface' && method === 'POST') {
    return { ok: true, revoked: 0, scope: body.surface, signed_out: false } as unknown as T;
  }
  if (path === '/api/sessions/revoke-host' && method === 'POST') {
    return { ok: true, revoked: 0, host: body.host, signed_out: false } as unknown as T;
  }
  if (path === '/api/sessions/revoke-others' && method === 'POST') {
    mockDb.sessions = mockDb.sessions.filter((s) => s.current);
    return { ok: true } as unknown as T;
  }
  if (path === '/api/sessions/revoke-all' && method === 'POST') {
    const revoked = mockDb.sessions.length;
    mockDb.sessions = [];
    return { ok: true, revoked } as unknown as T;
  }
  const sessionDelete = path.match(/^\/api\/sessions\/([^/]+)$/);
  if (sessionDelete && method === 'DELETE') {
    const id = decodeURIComponent(sessionDelete[1] as string);
    if (id === 'revoke-all') mockDb.sessions = [];
    else mockDb.sessions = mockDb.sessions.filter((s) => s.id !== id);
    return { ok: true } as unknown as T;
  }

  throw MISS;
}
