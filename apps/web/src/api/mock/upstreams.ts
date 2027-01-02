import { type FormatEntry, UPSTREAM_FORMATS } from '../types';
import { MISS } from './miss';
import { UPSTREAM_TYPES, mockAuditPush, mockDb, mockFormats, mockUpstreamInfo } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockUpstreams<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/upstreams' && method === 'GET') {
    return {
      types: UPSTREAM_TYPES,
      presets: [
        {
          id: 'openai',
          display: 'OpenAI',
          icon_name: 'openai',
          upstream_type: 'openai',
          base_url: 'https://api.openai.com/v1',
          formats: ['openai'],
          auth: 'bearer',
          session_mode: 'off',
          summary: 'OpenAI API',
        },
        {
          id: 'anthropic',
          display: 'Anthropic',
          icon_name: 'anthropic',
          upstream_type: 'anthropic',
          base_url: 'https://api.anthropic.com',
          formats: ['anthropic'],
          auth: 'x-api-key',
          session_mode: 'off',
          summary: 'Anthropic Messages API',
        },
        {
          id: 'gemini',
          display: 'Google Gemini',
          icon_name: 'google',
          upstream_type: 'google',
          base_url: 'https://generativelanguage.googleapis.com',
          formats: ['gemini'],
          auth: 'x-goog-api-key',
          session_mode: 'off',
          summary: 'Google Gemini API',
        },
        {
          id: 'opencode-go',
          display: 'OpenCode Go',
          icon_name: 'opencode-go',
          upstream_type: 'opencode-go',
          base_url: 'https://opencode.ai/zen/go/v1',
          formats: ['openai', 'anthropic'],
          auth: 'bearer',
          session_mode: 'auto',
          summary: 'OpenCode Go subscription lane',
        },
      ],
      upstreams: mockDb.config.upstreams.map(mockUpstreamInfo),
    } as unknown as T;
  }

  const upstreamItem = path.match(/^\/api\/upstreams\/([^/]+)(?:\/(default|test|probe))?$/);
  if (upstreamItem && !(upstreamItem[2] === 'default' && method === 'POST') && method !== 'DELETE') {
    const u = mockDb.config.upstreams.find((x) => x.name === decodeURIComponent(upstreamItem[1] as string));
    if (!u) throw new Error('provider not found');
    const cfg = u.cfg as Record<string, any>;
    if (upstreamItem[2] === 'test') {
      return { ok: true, status: 200, ms: u.health?.latency_ms ?? 100, checkedAt: Date.now() } as unknown as T;
    }
    if (upstreamItem[2] === 'probe' && method === 'POST') {
      const format = String(body?.format ?? '');
      if (!(UPSTREAM_FORMATS as readonly string[]).includes(format)) {
        throw new Error(`format must be one of: ${UPSTREAM_FORMATS.join(', ')}`);
      }
      cfg.formats = [
        ...(cfg.formats ?? []).filter((f: FormatEntry) => f.type !== format),
        { type: format, probe: 'passed' },
      ];
      return {
        upstream: u.name,
        format,
        probe: 'passed',
        status: 200,
        model: String(body?.model ?? 'gemini-2.5-flash'),
      } as unknown as T;
    }
    if (method === 'PATCH') {
      if (body.id !== undefined) {
        if (!/^[a-z0-9]+$/.test(String(body.id)))
          throw new Error('provider id must be lowercase letters and digits only');
        for (const other of mockDb.config.upstreams) {
          if (
            other.name !== u.name &&
            (other.cfg?.id ?? other.name.toLowerCase().replace(/[^a-z0-9]/g, '')) === body.id
          ) {
            throw new Error(`provider id '${body.id}' already used by '${other.name}'`);
          }
        }
        cfg.id = body.id;
      }
      if (body.base_url !== undefined) cfg.base_url = body.base_url ?? '';
      if (body.api_key !== undefined) cfg.api_key = body.api_key ?? undefined;
      if (body.session !== undefined) cfg.session = body.session ?? undefined;
      if (typeof body.session_mode === 'string') cfg.session_mode = body.session_mode;
      if (body.default_model !== undefined) cfg.default_model = body.default_model ?? undefined;
      if (body.context_window !== undefined) cfg.context_window = body.context_window ?? undefined;
      if (body.rpm !== undefined) cfg.rate_limit = body.rpm ? { requests_per_minute: body.rpm } : undefined;
      if (body.concurrency !== undefined) cfg.concurrency = body.concurrency ?? undefined;
      if (body.headers !== undefined) {
        const next: Record<string, string> = {};
        for (const [name, value] of Object.entries((body.headers ?? {}) as Record<string, string>)) {
          next[name] = value === '***' ? (cfg.headers?.[name] ?? value) : value;
        }
        cfg.headers = next;
      }
      if (body.formats !== undefined) cfg.formats = mockFormats(body.formats, cfg.formats ?? []);
      if (body.base_url !== undefined || body.api_key !== undefined) {
        if (cfg.formats?.length) cfg.formats = cfg.formats.map((f: FormatEntry) => ({ ...f, probe: 'untested' }));
      }
      if (typeof body.enabled === 'boolean') cfg.enabled = body.enabled;
      mockAuditPush('upstream.updated', u.name, Object.keys(body).join(' '));
    }
    return { ok: true, upstream: mockUpstreamInfo(u) } as unknown as T;
  }
  if (upstreamItem?.[2] === 'default' && method === 'DELETE') {
    for (const u of mockDb.config.upstreams) u.default = false;
    return { ok: true } as unknown as T;
  }

  if (path === '/api/upstreams' && method === 'POST') {
    const { name, type, base_url, api_key, default_model, session_mode } = body;
    if (!name) throw new Error('Provider name required');
    if (!UPSTREAM_TYPES.includes(type)) throw new Error(`type must be one of ${UPSTREAM_TYPES.join(', ')}`);
    if (mockDb.config.upstreams.some((u) => u.name === name)) {
      const err = new Error('Provider already exists');
      (err as any).status = 409;
      throw err;
    }
    const id = body.id ?? name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!/^[a-z0-9]+$/.test(id)) throw new Error('provider id must be lowercase letters and digits only');
    if (mockDb.config.upstreams.some((u) => (u.cfg?.id ?? u.name.toLowerCase().replace(/[^a-z0-9]/g, '')) === id)) {
      throw new Error(`provider id '${id}' already used by another provider`);
    }
    mockDb.config.upstreams.push({
      name,
      cfg: {
        id,
        type,
        base_url: base_url || '',
        enabled: true,
        context_window: 128000,
        api_key,
        formats: mockFormats(body.formats),
        ...(default_model ? { default_model } : {}),
        ...(session_mode ? { session_mode } : {}),
      },
      builtin: false,
      default: false,
      health: { status: 'healthy', latency_ms: 100 },
    });
    return { ok: true } as unknown as T;
  }

  if (path.startsWith('/api/upstreams/') && path.endsWith('/default') && method === 'POST') {
    const name = path.split('/')[3];
    for (const u of mockDb.config.upstreams) {
      u.default = u.name === name;
    }
    return { ok: true } as unknown as T;
  }

  if (path.startsWith('/api/upstreams/') && method === 'DELETE') {
    const name = path.split('/')[3];
    const u = mockDb.config.upstreams.find((x) => x.name === name);
    if (u?.builtin) {
      throw new Error('Cannot delete built-in provider');
    }
    mockDb.config.upstreams = mockDb.config.upstreams.filter((x) => x.name !== name);
    return { ok: true } as unknown as T;
  }

  throw MISS;
}
