import { MISS } from './miss';
import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockExposure<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/expose' && method === 'GET') {
    return mockDb.config.expose as unknown as T;
  }
  if (path === '/api/expose' && method === 'POST') {
    mockDb.config.expose.mode = body.mode;
    return { ok: true } as unknown as T;
  }
  if (path === '/api/tunnel' && method === 'GET') {
    return mockDb.config.expose.tunnel as unknown as T;
  }
  if (path === '/api/backup' && method === 'GET') {
    return {
      local: true,
      bundles: [
        { name: 'config', default: true, sensitive: false, available: true, summary: 'config.json' },
        { name: 'secrets', default: false, sensitive: true, available: true, summary: 'secrets.json' },
        { name: 'nodes', default: false, sensitive: true, available: true, summary: 'nodes.json' },
        { name: 'state', default: true, sensitive: false, available: true, summary: 'usage, sessions' },
        { name: 'logs', default: false, sensitive: false, available: true, summary: 'logs, inspector' },
      ],
    } as unknown as T;
  }
  if (path === '/api/backup/import' && method === 'POST') {
    return {
      created: new Date().toISOString(),
      ocproxy: 'mock',
      bundles: ['config', 'state'],
      encrypted: false,
      plan: [
        { name: 'config/config.json', bundle: 'config', action: 'overwrite', size: 812 },
        { name: 'state/sessions.json', bundle: 'state', action: 'unchanged', size: 120 },
      ],
      applied: Boolean(body?.apply),
      ...(body?.apply
        ? { written: 1, unchanged: 1, safety: '/mock/state/backups/pre-import.zip', restart_suggested: true }
        : {}),
    } as unknown as T;
  }
  if (path === '/api/tunnel/checks' && method === 'GET') {
    const running = Boolean(mockDb.config.expose.tunnel.running);
    return {
      checks: [
        {
          name: 'tunnel:process',
          ok: true,
          detail: running ? 'running quick pid 4242' : 'stopped (quick tunnels start on demand)',
        },
        ...(running ? [{ name: 'tunnel:connectors', ok: true, detail: '4 registered' }] : []),
      ],
    } as unknown as T;
  }
  if (path === '/api/tunnel' && method === 'POST' && body.action === 'preview') {
    return {
      ok: true,
      preview: {
        hostname: 'proxy.example.com',
        tunnel: 'home',
        target: '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0.cfargotunnel.com',
        zone: 'example.com',
        in_zone: true,
        existing: [{ type: 'A', name: 'proxy.example.com', content: '203.0.113.7', proxied: false }],
        action: 'overwrite',
        detail: 'replaces A 203.0.113.7',
      },
    } as unknown as T;
  }
  if (path === '/api/tunnel' && method === 'POST') {
    const running = body.action === 'start' || body.action === 'rotate';
    const quick = body.quick === true || body.action === 'rotate';
    mockDb.config.expose.tunnel = {
      running: body.action === 'stop' ? false : running || mockDb.config.expose.tunnel.running,
      url: running ? 'https://ocproxy-tunnel-demo.trycloudflare.com' : null,
      mode: running ? (quick ? 'quick' : 'named') : null,
      configured_mode: 'quick',
      connections: running ? 4 : 0,
      logged_in: true,
    };
    const cf = mockDb.status.services.find((s) => s.name === 'cloudflared');
    if (cf) {
      cf.running = running;
      cf.pid = running ? 98211 : null;
      cf.port = running ? 8080 : null;
    }
    return { ok: true } as unknown as T;
  }

  if (path === '/api/tunnel/login' && method === 'POST') {
    return { ok: true, exitCode: 0, stdout: 'mock login', stderr: '' } as unknown as T;
  }
  if (path === '/api/tailscale' && method === 'GET') {
    return mockDb.tailscaleState as unknown as T;
  }
  if (path === '/api/tailscale/login' && method === 'POST') {
    return { ok: true, login_url: null, state: mockDb.tailscaleState } as unknown as T;
  }
  if (path === '/api/tailscale' && method === 'POST') {
    return { ok: true, ...mockDb.tailscaleState } as unknown as T;
  }

  throw MISS;
}
