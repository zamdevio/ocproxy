import { mockConfig } from './config';
import { mockContext } from './context';
import { mockData } from './data';
import { mockEgress } from './egress';
import { mockExposure } from './exposure';
import { mockInspector } from './inspector';
import { MISS } from './miss';
import { mockNodes } from './nodes';
import { mockPlayground } from './playground';
import { mockRules } from './rules';
import { mockSessions } from './sessions';
import { mockSettings } from './settings';
import { csrfToken } from './state';
import { mockTokens } from './tokens';
import { mockUpstreams } from './upstreams';

/** Dispatch a mock API call through the domain handlers in route order. */
export function handleMockRequest<T>(path: string, options?: RequestInit): T {
  const method = options?.method || 'GET';
  const body = options?.body ? JSON.parse(options.body as string) : null;
  const req = { path, method, body };
  const handlers = [
    mockConfig,
    mockTokens,
    mockUpstreams,
    mockNodes,
    mockEgress,
    mockInspector,
    mockData,
    mockContext,
    mockRules,
    mockExposure,
    mockSessions,
    mockSettings,
  ];
  for (const handle of handlers) {
    try {
      return handle<T>(req);
    } catch (e) {
      if (e !== MISS) throw e;
    }
  }
  if (path === '/api/session' && method === 'GET') {
    return { csrf: csrfToken, local: true } as unknown as T;
  }
  return mockPlayground<T>(req);
}
