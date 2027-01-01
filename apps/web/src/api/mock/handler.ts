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

/** Older mock callers still hit `/api/upstreams`; the dashboard now uses `/api/providers`. */
function canonicalMockPath(path: string): string {
  const q = path.indexOf('?');
  const raw = q === -1 ? path : path.slice(0, q);
  const search = q === -1 ? '' : path.slice(q);
  if (raw === '/api/providers' || raw.startsWith('/api/providers/')) {
    return `/api/upstreams${raw.slice('/api/providers'.length)}${search}`;
  }
  if (raw.startsWith('/api/policies/providers/')) {
    return `/api/policies/upstreams/${raw.slice('/api/policies/providers/'.length)}${search}`;
  }
  return path;
}

/** Dispatch a mock API call through the domain handlers in route order. */
export function handleMockRequest<T>(path: string, options?: RequestInit): T {
  const method = options?.method || 'GET';
  const body = options?.body ? JSON.parse(options.body as string) : null;
  const req = { path: canonicalMockPath(path), method, body };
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
    return {
      csrf: csrfToken,
      local: true,
      surface: 'local',
      access: {
        view: true,
        'manage-data': true,
        'manage-upstreams': true,
        'manage-tokens': true,
        'manage-exposure': true,
        'manage-settings': true,
      },
    } as unknown as T;
  }
  return mockPlayground<T>(req);
}
