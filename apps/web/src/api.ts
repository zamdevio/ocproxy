/**
 * ocproxy typed fetch layer and in-memory mock data store.
 */
import { nodeNameFromEnrollmentUrl, parseNodeTokenEnrollment } from './nodeToken';

export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true'; // Set VITE_USE_MOCK=true for preview without daemon

const UPSTREAM_TYPES = [
  'opencode-free',
  'opencode-go',
  'opencode-console',
  'openai',
  'anthropic',
  'google',
  'openai-compatible',
];
const CONTEXT_STRATEGIES = ['passthrough', 'drop-tool-results', 'trim-oldest', 'truncate-middle'];

/** `/api/context`: the same fields as `ocproxy context show`. */
export interface ContextBudget {
  configured: boolean;
  enabled: boolean;
  strategy: string;
  /** null: use the upstream's context window. */
  max_tokens: number | null;
  reserve_output: number;
  safety_margin: number;
  keep_turns: number;
  keep_tail: number;
  strategies: string[];
  /** Tokens with their own context settings (GET only). */
  overrides?: Array<{ token: string; override: ContextOverride }>;
}

type ContextFields = Omit<ContextBudget, 'configured' | 'strategies' | 'overrides'>;

/** Only the fields a token sets itself; the rest come from the global settings. */
export type ContextOverride = Partial<ContextFields>;

/** `/api/context?token=NAME`: same as `ocproxy context show --token NAME`. */
export interface TokenContext {
  token: string;
  override: ContextOverride;
  effective: ContextFields;
  strategies: string[];
}

export const RULE_ACTIONS = ['allow', 'deny', 'limit'] as const;

/** One entry of `config.rules` (first match wins), as `ocproxy policy rule list --json` prints it. */
export interface PolicyRule {
  id: string;
  action: (typeof RULE_ACTIONS)[number];
  match: { client?: string; model?: string };
  limit?: { rpm?: number; max_output_tokens?: number };
}

/** Fields for add / edit: globs (`*` or blank = any); null clears a limit. */
export interface RulePatch {
  id?: string;
  action?: string;
  token?: string | null;
  model?: string | null;
  rpm?: number | null;
  max_output_tokens?: number | null;
}

export const TOKEN_PROTOCOLS = ['openai', 'anthropic', 'google'] as const;

/** `/api/tokens`: one API token as `ocproxy token get` sees it. */
export interface TokenView {
  name: string;
  prefix: string | null;
  status: 'active' | 'expired' | 'grace';
  scopes: string[];
  protocol: string;
  upstreams: string[];
  expires_at: string;
  grace_expires_at: string | null;
  issued_at: string | null;
  rpm: number | null;
  allowed_models: string[];
  denied_models: string[];
  max_body_bytes: number | null;
  tools_mode: string | null;
  node_link: boolean;
}

/** Fields `PATCH /api/tokens/:name` accepts. `null` clears a limit or override. */
export interface TokenPatch {
  upstreams?: string[];
  expires?: string;
  protocol?: string;
  rpm?: number | null;
  allowed_models?: string[];
  denied_models?: string[];
  max_body_bytes?: number | null;
  tools_mode?: string | null;
}

/** `/api/upstreams/:name`: one upstream as `ocproxy upstream get` sees it. Credentials never come back. */
export interface UpstreamInfo {
  name: string;
  /** Lowercase alphanumeric prefix (`id:model`) to disambiguate shared model names. */
  id: string;
  type: string;
  base_url: string | null;
  enabled: boolean;
  builtin: boolean;
  default: boolean;
  context_window: number | null;
  requires_session: boolean;
  has_api_key: boolean;
  has_session: boolean;
  /** Secret-looking values read `***`; sending `***` back keeps the stored value. */
  headers: Record<string, string>;
  rpm: number | null;
  concurrency: number | null;
}

/**
 * Fields `PATCH /api/upstreams/:name` accepts. `null` clears; `api_key` and
 * `session` are write-only (a string replaces, null clears, absent keeps).
 */
export interface UpstreamPatch {
  id?: string;
  base_url?: string | null;
  api_key?: string | null;
  session?: string | null;
  requires_session?: boolean;
  context_window?: number | null;
  rpm?: number | null;
  concurrency?: number | null;
  headers?: Record<string, string> | null;
  enabled?: boolean;
}

export interface UpstreamHealth {
  ok: boolean;
  status: number | null;
  ms: number | null;
  checkedAt: number;
  error?: string;
}

export interface AuditRow {
  time: string;
  action: string;
  subject: string;
  actor: string;
  detail: string;
}

export interface OcproxyEvent {
  type: 'log' | 'request' | 'health';
  name?: string;
  line?: string;
  trace?: any;
  service?: string;
  running?: boolean;
}

/**
 * Live push channel (SSE). EventSource sends the session cookie same-origin
 * automatically; callers get a close function and use polling as fallback.
 */
export function subscribeEvents(handlers: {
  onEvent?: (event: OcproxyEvent) => void;
  onOpen?: () => void;
  onError?: () => void;
}): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return () => {};
  try {
    const source = new EventSource('/api/events');
    source.onmessage = (message) => {
      try {
        handlers.onEvent?.(JSON.parse(message.data) as OcproxyEvent);
      } catch {}
    };
    source.onopen = () => handlers.onOpen?.();
    source.onerror = () => handlers.onError?.();
    return () => source.close();
  } catch {
    return () => {};
  }
}

export function notifyNotImplemented(path: string) {
  try {
    window.dispatchEvent(new CustomEvent('ocp:not-implemented', { detail: { path } }));
  } catch {}
}

let csrfToken = 'ocp_csrf_token_mock_99a8f';

interface ClientConfig {
  token_prefix: string;
  scopes: string[];
  upstreams: string[];
  upstream: string;
  protocol: string;
  expires_at: string;
  rate_limit?: number;
  max_body_bytes?: number;
  budget_limit_tokens?: number;
  [key: string]: any;
}

interface MockDb {
  status: {
    version: string;
    platform: string;
    paths: Record<string, string>;
    services: Array<{
      name: 'proxy' | 'cloudflared';
      running: boolean;
      pid: number | null;
      port: number | null;
      enabled?: boolean;
      mode?: string;
      path?: string;
      url?: string | null;
    }>;
    tunnel?: { running: boolean; url: string | null };
  };
  config: {
    port: number;
    host: string;
    metrics: boolean;
    expose_tailscale?: boolean;
    expose_cloudflared?: boolean;
    session_ttl_ms: number | null;
    _reload_error: string;
    egress: string[];
    clients: Record<string, ClientConfig>;
    upstreams: Array<any>;
    nodes: Array<any>;
    models: Record<string, string[]>;
    usage: {
      totals: {
        requests: number;
        errors: number;
        ms: number;
        bytesIn: number;
        bytesOut: number;
        deltaRequests?: number;
      };
      series: Array<{ day: string; requests: number; errors: number }>;
      byClient: Record<string, any>;
      byUpstream: Record<string, any>;
    };
    contextBudget: any;
    failover: {
      enabled: boolean;
      max_retries: number;
      fallback_chain: Array<{ upstream: string; fallback: string; condition: string }>;
      circuit_breakers: Array<{ name: string; state: 'CLOSED' | 'HALF_OPEN' | 'TRIPPED'; failures: number }>;
    };
    inspector: Array<{
      id: string;
      timestamp: string;
      client: string;
      model: string;
      upstream: string;
      status: number;
      latency_ms: number;
      tokens: number;
      prompt: string;
      response: string;
    }>;
    policies: Array<any>;
    expose: {
      mode: 'local' | 'tailscale' | 'cloudflared';
      tailscale: string | null;
      cloudflared: boolean;
      tunnel: {
        running: boolean;
        url: string | null;
        mode?: 'quick' | 'named' | null;
        configured_mode?: 'quick' | 'named';
        connections?: number;
        logged_in?: boolean;
      };
    };
    logs: Record<string, string[]>;
  };
}

// In-memory mock database state
const mockDb: MockDb = {
  status: {
    version: '0.9.4-beta',
    platform: 'darwin-arm64',
    paths: {
      config: '/Users/developer/.ocproxy/config.yaml',
      data: '/Users/developer/.ocproxy/data',
      state: '/Users/developer/.ocproxy/state.db',
      cache: '/Users/developer/.ocproxy/cache',
      logs: '/Users/developer/.ocproxy/logs',
      runtime: '/Users/developer/.ocproxy/run',
    },
    services: [
      { name: 'proxy', running: true, pid: 48912, port: 7410 },
      { name: 'cloudflared', running: false, pid: null, port: null, url: null },
    ],
    tunnel: { running: false, url: null },
  },
  config: {
    port: 7410,
    host: '127.0.0.1',
    metrics: true,
    session_ttl_ms: 86400000,
    _reload_error: '',
    egress: ['https://api.openai.com', 'https://api.anthropic.com', 'https://generativelanguage.googleapis.com'],
    clients: {
      'cursor-agent': {
        token_prefix: 'ocp_7f8a',
        scopes: ['proxy'],
        upstreams: ['anthropic', 'openai'],
        upstream: 'anthropic',
        protocol: 'openai',
        expires_at: '2026-12-31T23:59:59Z',
        rate_limit: 60,
        max_body_bytes: 10485760,
        budget_limit_tokens: 500000,
      },
      'dev-script': {
        token_prefix: 'ocp_3b21',
        scopes: ['proxy'],
        upstreams: ['gemini'],
        upstream: 'gemini',
        protocol: 'openai',
        expires_at: '2026-06-30T00:00:00Z',
        rate_limit: 30,
        max_body_bytes: 5242880,
        budget_limit_tokens: 100000,
      },
    },
    upstreams: [
      {
        name: 'anthropic',
        cfg: { type: 'anthropic', base_url: 'https://api.anthropic.com', enabled: true, context_window: 200000 },
        builtin: true,
        default: true,
        health: { status: 'healthy', latency_ms: 124 },
      },
      {
        name: 'openai',
        cfg: { type: 'openai', base_url: 'https://api.openai.com/v1', enabled: true, context_window: 128000 },
        builtin: true,
        default: false,
        health: { status: 'healthy', latency_ms: 89 },
      },
      {
        name: 'gemini',
        cfg: {
          type: 'google',
          base_url: 'https://generativelanguage.googleapis.com/v1beta',
          enabled: true,
          context_window: 1048576,
        },
        builtin: true,
        default: false,
        health: { status: 'healthy', latency_ms: 156 },
      },
      {
        name: 'local-ollama',
        cfg: { type: 'openai-compatible', base_url: 'http://127.0.0.1:11434', enabled: true, context_window: 32768 },
        builtin: false,
        default: false,
        health: { status: 'degraded', latency_ms: 450 },
      },
    ],
    nodes: [
      {
        name: 'node-us-west-1',
        url: 'https://proxy-us1.ocproxy.dev',
        label: 'us-west',
        enabled: true,
        usedToday: 42,
        softCap: 150,
        has_token: true,
      },
      {
        name: 'node-eu-central',
        url: 'https://proxy-eu1.ocproxy.dev',
        enabled: true,
        usedToday: 18,
        softCap: 150,
        has_token: false,
        cooldownUntil: 0,
      },
    ],
    models: {
      anthropic: ['claude-3-5-sonnet-20241022', 'claude-3-5-haiku-20241022', 'claude-3-opus-20240229'],
      openai: ['gpt-4o', 'gpt-4o-mini', 'o1-preview', 'o3-mini'],
      gemini: ['gemini-2.5-pro', 'gemini-2.5-flash'],
      'local-ollama': ['llama3.3:70b', 'deepseek-r1:70b'],
    },
    usage: {
      totals: { requests: 14280, errors: 42, ms: 312, bytesIn: 48920100, bytesOut: 124891020, deltaRequests: 12.4 },
      series: [
        { day: 'Mon', requests: 1820, errors: 4 },
        { day: 'Tue', requests: 2100, errors: 6 },
        { day: 'Wed', requests: 1950, errors: 3 },
        { day: 'Thu', requests: 2400, errors: 8 },
        { day: 'Fri', requests: 2280, errors: 5 },
        { day: 'Sat', requests: 1750, errors: 2 },
        { day: 'Sun', requests: 1980, errors: 14 },
      ],
      byClient: {
        'cursor-agent': { requests: 9420, errors: 12, ms: 290, bytesIn: 32100000, bytesOut: 94000000 },
        'dev-script': { requests: 4860, errors: 30, ms: 350, bytesIn: 16820100, bytesOut: 30891020 },
      },
      byUpstream: {
        anthropic: { requests: 8100, errors: 10, ms: 275, bytesIn: 28000000, bytesOut: 82000000, share: 57 },
        openai: { requests: 4200, errors: 18, ms: 210, bytesIn: 14000000, bytesOut: 31000000, share: 29 },
        gemini: { requests: 1980, errors: 14, ms: 420, bytesIn: 6920100, bytesOut: 11891020, share: 14 },
      },
    },
    contextBudget: {
      configured: true,
      enabled: true,
      strategy: 'trim-oldest',
      max_tokens: null,
      reserve_output: 1024,
      safety_margin: 256,
      keep_turns: 3,
      keep_tail: 8,
      strategies: CONTEXT_STRATEGIES,
    },
    failover: {
      enabled: true,
      max_retries: 3,
      fallback_chain: [
        { upstream: 'anthropic', fallback: 'openai', condition: 'rate_limit_or_5xx' },
        { upstream: 'openai', fallback: 'local-ollama', condition: 'timeout_or_offline' },
      ],
      circuit_breakers: [
        { name: 'anthropic', state: 'CLOSED', failures: 0 },
        { name: 'openai', state: 'CLOSED', failures: 1 },
        { name: 'gemini', state: 'CLOSED', failures: 0 },
        { name: 'local-ollama', state: 'HALF_OPEN', failures: 3 },
      ],
    },
    inspector: [
      {
        id: 'req_992a1',
        timestamp: '2026-12-10T07:11:00Z',
        client: 'cursor-agent',
        model: 'claude-3-5-sonnet-20241022',
        upstream: 'anthropic',
        status: 200,
        latency_ms: 142,
        tokens: 128,
        prompt: 'Explain proxy middleware architecture in 2 sentences.',
        response:
          'A proxy middleware sits between incoming client requests and upstream endpoints to inspect, validate, and route traffic securely. It provides centralized rate limiting, context budgeting, and auth enforcement.',
      },
      {
        id: 'req_881b2',
        timestamp: '2026-12-10T07:09:15Z',
        client: 'dev-script',
        model: 'gemini-2.5-flash',
        upstream: 'gemini',
        status: 200,
        latency_ms: 189,
        tokens: 84,
        prompt: 'Summarize JSON log payload.',
        response: 'Log event processed successfully with 0 exceptions.',
      },
      {
        id: 'req_773c4',
        timestamp: '2026-12-10T07:05:30Z',
        client: 'cursor-agent',
        model: 'gpt-4o',
        upstream: 'openai',
        status: 429,
        latency_ms: 95,
        tokens: 12,
        prompt: 'Generate code snippet for SSE reader.',
        response:
          'Error: Rate limit exceeded (HTTP 429). Upstream failover engaged fallback chain to OpenAI secondary.',
      },
    ],
    policies: [
      {
        id: 'pol_1',
        match: { client: 'cursor-agent', model: 'claude-*' },
        action: 'allow',
        limit: { rpm: 120, max_output_tokens: 8192 },
      },
      {
        id: 'pol_2',
        match: { client: '*', model: 'o1-*' },
        action: 'limit',
        limit: { rpm: 15, max_output_tokens: 4096 },
      },
      {
        id: 'pol_3',
        match: { client: 'untrusted-*' },
        action: 'deny',
      },
    ],
    expose: {
      mode: 'tailscale',
      tailscale: 'ocproxy-dev.tail1234.ts.net',
      cloudflared: true,
      tunnel: { running: false, url: null },
    },
    logs: {
      proxy: [
        '[2026-12-10T05:48:00Z] INFO [proxy] starting listener on 127.0.0.1:7410',
        '[2026-12-10T05:48:02Z] INFO [router] loaded 4 upstreams, default=anthropic',
        '[2026-12-10T05:48:15Z] REQ [cursor-agent] POST /openai/v1/chat/completions -> anthropic (claude-3-5-sonnet-20241022) 200 OK [142ms]',
        '[2026-12-10T05:49:10Z] REQ [dev-script] POST /openai/v1/chat/completions -> gemini (gemini-2.5-flash) 200 OK [189ms]',
      ],
      cloudflared: ['[2026-12-10T05:48:00Z] INFO [tunnel] cloudflared binary ready'],
    },
  },
};

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  if (USE_MOCK) {
    await new Promise((r) => setTimeout(r, 150));
    return handleMockRequest<T>(path, options);
  }
  return (await apiRequest(path, options)).json();
}

/** Authenticated request with CSRF and error handling; the caller reads the body. */
async function apiRequest(path: string, options?: RequestInit): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };

  if (options?.method && options.method !== 'GET' && path !== '/api/session') {
    try {
      const session = await apiFetch<{ csrf: string }>('/api/session');
      if (session?.csrf) csrfToken = session.csrf;
    } catch {
      // fall back to cached token
    }
    headers['x-ocproxy-csrf'] = csrfToken;
  }

  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers,
    });
    window.dispatchEvent(new Event('ocp:online'));
  } catch {
    window.dispatchEvent(new Event('ocp:offline'));
    throw new Error('ocproxy is unreachable');
  }

  if (res.status === 401) {
    window.location.href = '/login?expired=1';
    throw new Error('Unauthorized');
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: res.statusText }));
    const message = typeof errBody.error === 'string' ? errBody.error : JSON.stringify(errBody.error || res.statusText);
    if (res.status === 404 && (message === 'not found' || message === 'Not Found' || message === res.statusText)) {
      notifyNotImplemented(path);
    }
    throw new Error(message);
  }

  return res;
}

const mockAudit: AuditRow[] = [
  { time: '2026-12-01T10:00:00.000Z', action: 'token.created', subject: 'cursor-agent', actor: 'cli', detail: '' },
];

function mockUpstreamInfo(u: any) {
  const cfg = u.cfg ?? {};
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries((cfg.headers ?? {}) as Record<string, string>)) {
    headers[name] = /authorization|api-key|token|secret|cookie/i.test(name) ? '***' : value;
  }
  return {
    name: u.name,
    id: cfg.id ?? u.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
    type: cfg.type,
    base_url: cfg.base_url || null,
    enabled: cfg.enabled !== false,
    builtin: Boolean(u.builtin),
    default: Boolean(u.default),
    context_window: cfg.context_window ?? null,
    requires_session: cfg.requires_session === true,
    has_api_key: Boolean(cfg.api_key),
    has_session: Boolean(cfg.session),
    headers,
    rpm: cfg.rate_limit?.requests_per_minute ?? null,
    concurrency: cfg.concurrency ?? null,
    cfg: { ...cfg, api_key: undefined, session: undefined, headers },
  };
}

function mockRule(rule: PolicyRule, patch: RulePatch): PolicyRule {
  const glob = (value: string | null | undefined) => (value?.trim() && value.trim() !== '*' ? value.trim() : undefined);
  const next: PolicyRule = { ...rule, match: { ...rule.match }, limit: { ...rule.limit } };
  if (patch.id) next.id = patch.id;
  if (patch.action) next.action = patch.action as PolicyRule['action'];
  if (patch.token !== undefined) next.match.client = glob(patch.token);
  if (patch.model !== undefined) next.match.model = glob(patch.model);
  if (patch.rpm !== undefined) next.limit = { ...next.limit, rpm: patch.rpm ?? undefined };
  if (patch.max_output_tokens !== undefined) {
    next.limit = { ...next.limit, max_output_tokens: patch.max_output_tokens ?? undefined };
  }
  if (next.action !== 'limit') next.limit = undefined;
  else if (!next.limit?.rpm && !next.limit?.max_output_tokens) {
    throw new Error('a limit rule needs rpm and/or max output tokens');
  }
  return next;
}

function mockAuditPush(action: string, subject: string, detail: string): void {
  mockAudit.push({ time: new Date().toISOString(), action, subject, actor: 'dashboard', detail });
}

function mockTokenView(name: string, client: any): TokenView {
  const rpm = typeof client.rate_limit === 'number' ? client.rate_limit : client.rate_limit?.requests_per_minute;
  return {
    name,
    prefix: client.token_prefix ?? null,
    status:
      client.expires_at && client.expires_at !== 'never' && Date.parse(client.expires_at) < Date.now()
        ? 'expired'
        : 'active',
    scopes: client.scopes ?? ['proxy'],
    protocol: client.protocol ?? 'openai',
    upstreams: client.upstreams ?? [],
    expires_at: client.expires_at ?? 'never',
    grace_expires_at: null,
    issued_at: null,
    rpm: rpm ?? null,
    allowed_models: client.allowed_models ?? [],
    denied_models: client.denied_models ?? [],
    max_body_bytes: client.max_body_bytes ?? null,
    tools_mode: client.tools_mode ?? null,
    node_link: client.node_link === true,
  };
}

function handleMockRequest<T>(path: string, options?: RequestInit): T {
  const method = options?.method || 'GET';
  const body = options?.body ? JSON.parse(options.body as string) : null;

  if (path === '/api/session' && method === 'GET') {
    return { csrf: csrfToken } as unknown as T;
  }

  if (path === '/api/status' && method === 'GET') {
    return mockDb.status as unknown as T;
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

  if (path === '/api/tokens' && method === 'GET') {
    return {
      tokens: Object.entries(mockDb.config.clients).map(([name, client]) => mockTokenView(name, client)),
    } as unknown as T;
  }

  if (path.startsWith('/api/audit') && method === 'GET') {
    const name = new URL(path, 'http://mock').searchParams.get('name');
    return { audit: mockAudit.filter((row) => !name || row.subject === name) } as unknown as T;
  }

  if (path.endsWith('/rename') && path.startsWith('/api/tokens/') && method === 'POST') {
    const name = decodeURIComponent(path.split('/')[3] ?? '');
    const client = mockDb.config.clients[name];
    if (!client) throw new Error(`token '${name}' not found`);
    if (mockDb.config.clients[body.to]) throw new Error(`token '${body.to}' already exists`);
    delete mockDb.config.clients[name];
    mockDb.config.clients[body.to] = client;
    mockAuditPush('token.renamed', body.to, `from=${name}`);
    return { ok: true, token: mockTokenView(body.to, client) } as unknown as T;
  }

  if (/^\/api\/tokens\/[^/]+$/.test(path) && (method === 'GET' || method === 'PATCH')) {
    const name = decodeURIComponent(path.split('/')[3] ?? '');
    const client = mockDb.config.clients[name];
    if (!client) throw new Error(`token '${name}' not found`);
    if (method === 'PATCH') {
      if (body.rpm !== undefined) (client as any).rate_limit = body.rpm === null ? undefined : body.rpm;
      if (Array.isArray(body.upstreams)) client.upstreams = body.upstreams;
      for (const key of ['protocol', 'allowed_models', 'denied_models', 'max_body_bytes', 'tools_mode']) {
        if (body[key] !== undefined) (client as any)[key] = body[key] ?? undefined;
      }
      if (typeof body.expires === 'string') client.expires_at = body.expires || 'never';
      mockAuditPush('token.updated', name, Object.keys(body).join(' '));
      return { ok: true, token: mockTokenView(name, client) } as unknown as T;
    }
    return mockTokenView(name, client) as unknown as T;
  }

  if (path === '/api/tokens' && method === 'POST') {
    const name = body.name || `client-${Date.now()}`;
    const token = `ocp_${Math.random().toString(36).substring(2, 10)}${Math.random().toString(36).substring(2, 10)}`;
    const expires = body.expires || '2027-01-01T00:00:00Z';
    mockDb.config.clients[name] = {
      token_prefix: token.substring(0, 8),
      scopes: ['proxy'],
      upstreams: body.upstreams?.length ? body.upstreams : ['anthropic', 'openai'],
      upstream: 'anthropic',
      protocol: 'openai',
      expires_at: expires,
      rate_limit: 60,
    };
    mockAuditPush('token.created', name, '');
    return {
      name,
      token,
      expires,
      upstreams: mockDb.config.clients[name].upstreams,
      upstreams_defaulted: !body.upstreams?.length,
    } as unknown as T;
  }

  if (path.startsWith('/api/tokens/') && path.endsWith('/rotate') && method === 'POST') {
    const name = path.split('/')[3];
    const token = `ocp_${Math.random().toString(36).substring(2, 10)}${Math.random().toString(36).substring(2, 10)}`;
    if (mockDb.config.clients[name]) {
      mockDb.config.clients[name].token_prefix = token.substring(0, 12);
    }
    const grace = Number(body?.grace_hours ?? 24);
    const graceEnd = grace > 0 ? new Date(Date.now() + grace * 3_600_000).toISOString() : null;
    mockAuditPush('token.rotated', name, graceEnd ? `grace until ${graceEnd}` : 'no grace window');
    return { name, token, prefix: token.substring(0, 12), grace_expires_at: graceEnd } as unknown as T;
  }

  if (path.startsWith('/api/tokens/') && method === 'DELETE') {
    const name = decodeURIComponent(path.split('/')[3] ?? '');
    delete mockDb.config.clients[name];
    mockAuditPush('token.removed', name, '');
    return { ok: true } as unknown as T;
  }

  if (path === '/api/upstreams' && method === 'GET') {
    return { types: UPSTREAM_TYPES, upstreams: mockDb.config.upstreams.map(mockUpstreamInfo) } as unknown as T;
  }

  const upstreamItem = path.match(/^\/api\/upstreams\/([^/]+)(?:\/(default|test))?$/);
  if (upstreamItem && !(upstreamItem[2] === 'default' && method === 'POST') && method !== 'DELETE') {
    const u = mockDb.config.upstreams.find((x) => x.name === decodeURIComponent(upstreamItem[1] as string));
    if (!u) throw new Error('upstream not found');
    if (upstreamItem[2] === 'test') {
      return { ok: true, status: 200, ms: u.health?.latency_ms ?? 100, checkedAt: Date.now() } as unknown as T;
    }
    if (method === 'PATCH') {
      const cfg = u.cfg as Record<string, any>;
      if (body.id !== undefined) {
        if (!/^[a-z0-9]+$/.test(String(body.id)))
          throw new Error('upstream id must be lowercase letters and digits only');
        for (const other of mockDb.config.upstreams) {
          if (
            other.name !== u.name &&
            (other.cfg?.id ?? other.name.toLowerCase().replace(/[^a-z0-9]/g, '')) === body.id
          ) {
            throw new Error(`upstream id '${body.id}' already used by '${other.name}'`);
          }
        }
        cfg.id = body.id;
      }
      if (body.base_url !== undefined) cfg.base_url = body.base_url ?? '';
      if (body.api_key !== undefined) cfg.api_key = body.api_key ?? undefined;
      if (body.session !== undefined) cfg.session = body.session ?? undefined;
      if (typeof body.requires_session === 'boolean') cfg.requires_session = body.requires_session;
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
      if (typeof body.enabled === 'boolean') cfg.enabled = body.enabled;
      mockAuditPush('upstream.updated', u.name, Object.keys(body).join(' '));
    }
    return { ok: true, upstream: mockUpstreamInfo(u), ...mockUpstreamInfo(u) } as unknown as T;
  }
  if (upstreamItem?.[2] === 'default' && method === 'DELETE') {
    for (const u of mockDb.config.upstreams) u.default = false;
    return { ok: true } as unknown as T;
  }

  if (path === '/api/upstreams' && method === 'POST') {
    const { name, type, base_url, api_key } = body;
    if (!name) throw new Error('Upstream name required');
    if (!UPSTREAM_TYPES.includes(type)) throw new Error(`type must be one of ${UPSTREAM_TYPES.join(', ')}`);
    if (mockDb.config.upstreams.some((u) => u.name === name)) {
      const err = new Error('Upstream already exists');
      (err as any).status = 409;
      throw err;
    }
    const id = body.id ?? name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!/^[a-z0-9]+$/.test(id)) throw new Error('upstream id must be lowercase letters and digits only');
    if (mockDb.config.upstreams.some((u) => (u.cfg?.id ?? u.name.toLowerCase().replace(/[^a-z0-9]/g, '')) === id)) {
      throw new Error(`upstream id '${id}' already used by another upstream`);
    }
    mockDb.config.upstreams.push({
      name,
      cfg: { id, type, base_url: base_url || '', enabled: true, context_window: 128000, api_key },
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
      throw new Error('Cannot delete built-in upstream');
    }
    mockDb.config.upstreams = mockDb.config.upstreams.filter((x) => x.name !== name);
    return { ok: true } as unknown as T;
  }

  if (path === '/api/nodes' && method === 'GET') {
    return {
      nodes: mockDb.config.nodes.map((n: any) => ({
        ...n,
        token: undefined,
        has_token: Boolean(n.has_token ?? n.token),
      })),
    } as unknown as T;
  }
  if (path === '/api/nodes' && method === 'POST') {
    const { name, url, cap, label, token } = body;
    mockDb.config.nodes.push({
      name,
      url,
      label: label || undefined,
      enabled: true,
      usedToday: 0,
      softCap: cap ?? 150,
      has_token: Boolean(token),
      cooldownUntil: 0,
    });
    return {
      nodes: mockDb.config.nodes.map((n: any) => ({
        ...n,
        token: undefined,
        has_token: Boolean(n.has_token ?? n.token),
      })),
    } as unknown as T;
  }
  if (path === '/api/nodes/enroll' && method === 'POST') {
    const parsed = parseNodeTokenEnrollment(body.enrollment || JSON.stringify(body));
    if (!parsed) throw new Error('invalid enrollment JSON');
    const name = body.name?.trim() || nodeNameFromEnrollmentUrl(parsed.url);
    const existing = mockDb.config.nodes.find(
      (n: any) => n.name === name || ((parsed as any).host_id && n.host_id === (parsed as any).host_id),
    );
    const cap = typeof body.cap === 'number' && body.cap > 0 ? body.cap : 150;
    if (existing) {
      existing.url = parsed.url;
      existing.softCap = cap;
      return {
        ok: true,
        updated: true,
        already_exists: true,
        node: existing,
        token_count: (existing.token_count ?? 1) + 1,
      } as unknown as T;
    }
    const created = {
      name,
      url: parsed.url,
      label: parsed.label,
      host_id: (parsed as any).host_id,
      enabled: true,
      softCap: cap,
      usedToday: 0,
      cooldownUntil: 0,
      has_token: true,
      token_count: 1,
    };
    mockDb.config.nodes.push(created);
    return { ok: true, created: true, node: created, token_count: 1 } as unknown as T;
  }
  if (path.match(/^\/api\/nodes\/[^/]+\/(probe|wake|reset|enable|disable)$/) && method === 'POST') {
    const parts = path.split('/');
    const name = parts[3];
    const action = parts[4];
    const node = mockDb.config.nodes.find((n: any) => n.name === name);
    if (!node) throw new Error('node not found');
    if (action === 'enable' || action === 'disable') {
      node.enabled = action === 'enable';
      return { ok: true, node: { ...node, token: undefined, has_token: Boolean(node.has_token) } } as unknown as T;
    }
    if (action === 'reset') {
      node.usedToday = 0;
      node.cooldownUntil = 0;
      node.lastError = undefined;
      return {
        ok: true,
        node: { ...node, token: undefined, has_token: Boolean(node.has_token) },
        counters: 'reset',
        cooldown: 'cleared',
      } as unknown as T;
    }
    node.lastProbe = { at: Date.now(), ok: true, detail: 'HTTP 200' };
    node.cooldownUntil = 0;
    return {
      ok: true,
      action,
      node: { ...node, token: undefined, has_token: Boolean(node.has_token) },
      reachable: true,
      detail: 'HTTP 200',
      latency_ms: 12,
    } as unknown as T;
  }
  if (path.match(/^\/api\/nodes\/(probe|wake|reset)$/) && method === 'POST') {
    const action = path.split('/')[3];
    if (action === 'reset') {
      for (const node of mockDb.config.nodes) {
        node.usedToday = 0;
        node.cooldownUntil = 0;
      }
      return { ok: true, reset: mockDb.config.nodes.length, counters: 'reset', cooldown: 'cleared' } as unknown as T;
    }
    return {
      ok: true,
      action,
      nodes: mockDb.config.nodes.map((n: any) => ({
        name: n.name,
        reachable: true,
        detail: 'HTTP 200',
        latency_ms: 12,
      })),
    } as unknown as T;
  }
  if (path.startsWith('/api/nodes/') && method === 'PATCH') {
    const name = path.split('/')[3];
    const node = mockDb.config.nodes.find((n: any) => n.name === name);
    if (!node) throw new Error('node not found');
    if (typeof body.url === 'string' && body.url.trim()) node.url = body.url.trim();
    if (body.label === null || body.label === '') node.label = undefined;
    else if (typeof body.label === 'string') node.label = body.label;
    if (typeof body.cap === 'number' && body.cap > 0) node.softCap = body.cap;
    if (body.token === null || body.token === '') node.has_token = false;
    else if (typeof body.token === 'string' && body.token) node.has_token = true;
    if (typeof body.enabled === 'boolean') node.enabled = body.enabled;
    return { ok: true, node: { ...node, token: undefined, has_token: Boolean(node.has_token) } } as unknown as T;
  }
  if (path.startsWith('/api/nodes/') && method === 'DELETE') {
    const name = path.split('/')[3];
    mockDb.config.nodes = mockDb.config.nodes.filter((n: any) => n.name !== name);
    return {
      nodes: mockDb.config.nodes.map((n: any) => ({
        ...n,
        token: undefined,
        has_token: Boolean(n.has_token ?? n.token),
      })),
    } as unknown as T;
  }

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

  if (path === '/api/models' && method === 'GET') {
    return { models: mockDb.config.models } as unknown as T;
  }
  if (path === '/api/usage' && method === 'GET') {
    return mockDb.config.usage as unknown as T;
  }

  if (path === '/api/failover' && method === 'GET') {
    return mockDb.config.failover as unknown as T;
  }
  if (path === '/api/failover' && method === 'POST') {
    Object.assign(mockDb.config.failover, body);
    return { ok: true } as unknown as T;
  }

  if (path === '/api/inspector' && method === 'GET') {
    return { traces: mockDb.config.inspector } as unknown as T;
  }
  if (path === '/api/inspector/replay' && method === 'POST') {
    const { id } = body;
    const trace = mockDb.config.inspector.find((t) => t.id === id) || mockDb.config.inspector[0];
    return {
      status: 200,
      replayed_at: new Date().toISOString(),
      trace,
      reply: { choices: [{ message: { content: trace.response } }] },
    } as unknown as T;
  }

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

  if (path.startsWith('/api/logs') && method === 'GET') {
    const urlObj = new URL(`http://localhost${path}`);
    const name = urlObj.searchParams.get('name') || 'proxy';
    const lines = mockDb.config.logs[name] || ['[INFO] no logs available'];
    return { name, lines } as unknown as T;
  }

  if (path === '/api/service' && method === 'POST') {
    const { name, action } = body;
    const srv = mockDb.status.services.find((s) => s.name === name);
    if (srv) {
      srv.running = action === 'start' || action === 'restart';
      srv.pid = srv.running ? Math.floor(10000 + Math.random() * 50000) : null;
      srv.port = srv.running ? (name === 'proxy' ? 7410 : 7411) : null;
    }
    return { exitCode: 0, stdout: `service ${name} ${action}ed successfully`, stderr: '' } as unknown as T;
  }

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

  if (path === '/api/rules' && method === 'GET') {
    return { rules: mockDb.config.policies } as unknown as T;
  }
  if (path === '/api/rules' && method === 'POST') {
    const id = body.id || `rule_${Date.now().toString(36)}`;
    if (mockDb.config.policies.some((rule: any) => rule.id === id)) throw new Error(`rule '${id}' already exists`);
    const rule = mockRule({ id, match: {}, action: 'deny' }, body);
    mockDb.config.policies.push(rule);
    return { ok: true, rule, position: mockDb.config.policies.length - 1 } as unknown as T;
  }
  const ruleItem = path.match(/^\/api\/rules\/([^/]+)(\/move)?$/);
  if (ruleItem) {
    const id = decodeURIComponent(ruleItem[1] ?? '');
    const index = mockDb.config.policies.findIndex((rule: any) => rule.id === id);
    if (index < 0) {
      if (method === 'DELETE') return { ok: true, missing: true } as unknown as T;
      throw new Error(`rule '${id}' not found`);
    }
    if (ruleItem[2] && method === 'POST') {
      const [rule] = mockDb.config.policies.splice(index, 1);
      const to = Math.min(Number(body.to), mockDb.config.policies.length);
      mockDb.config.policies.splice(to, 0, rule);
      return { ok: true, id, from: index, to } as unknown as T;
    }
    if (method === 'PATCH') {
      const before = mockDb.config.policies[index];
      const rule = mockRule(before, body);
      mockDb.config.policies[index] = rule;
      return { ok: true, rule, before } as unknown as T;
    }
    if (method === 'DELETE') {
      mockDb.config.policies.splice(index, 1);
      return { ok: true, remaining: mockDb.config.policies.length } as unknown as T;
    }
  }

  if (path === '/api/policies' && method === 'GET') {
    return {
      rules: mockDb.config.policies,
      clients: Object.entries(mockDb.config.clients).map(([name, client]: [string, any]) => ({
        name,
        rpm:
          client.rate_limit?.requests_per_minute ?? (typeof client.rate_limit === 'number' ? client.rate_limit : null),
        allowed_models: client.allowed_models ?? [],
        denied_models: client.denied_models ?? [],
        max_body_bytes: client.max_body_bytes ?? null,
        tools_mode: client.tools_mode ?? null,
        expires_at: client.expires_at ?? 'never',
        upstreams: client.upstreams ?? (client.upstream ? [client.upstream] : []),
      })),
      tools_mode: 'merge',
      upstreams: (mockDb.config.upstreams ?? []).map((u: any) => ({
        name: u.name,
        rpm: u.cfg?.rate_limit?.requests_per_minute ?? null,
        concurrency: u.cfg?.concurrency ?? null,
        enabled: u.enabled !== false,
      })),
      nodes: (mockDb.config.nodes ?? []).map((n: any) => ({
        name: n.name,
        softCap: n.softCap ?? 150,
        enabled: n.enabled !== false,
        usedToday: n.usedToday ?? 0,
        label: n.label ?? null,
      })),
    } as unknown as T;
  }
  if (path.startsWith('/api/policies/tokens/') && method === 'PATCH') {
    const name = decodeURIComponent(path.split('/')[4] ?? '');
    const client = mockDb.config.clients[name];
    if (!client) throw new Error('token not found');
    if (body.rpm === null || body.rpm === '') (client as any).rate_limit = undefined;
    else if (typeof body.rpm === 'number') (client as any).rate_limit = { requests_per_minute: body.rpm };
    if (Array.isArray(body.allowed_models)) client.allowed_models = body.allowed_models;
    if (Array.isArray(body.denied_models)) client.denied_models = body.denied_models;
    if (body.max_body_bytes === null || body.max_body_bytes === '') client.max_body_bytes = undefined;
    else if (typeof body.max_body_bytes === 'number') client.max_body_bytes = body.max_body_bytes;
    if (typeof body.expires_at === 'string') client.expires_at = body.expires_at;
    if (body.tools_mode === null || typeof body.tools_mode === 'string')
      (client as any).tools_mode = body.tools_mode ?? undefined;
    if (Array.isArray(body.upstreams)) {
      client.upstreams = body.upstreams;
      client.upstream = body.upstreams[0];
    }
    return { ok: true, client: { name, ...client } } as unknown as T;
  }
  if (path.startsWith('/api/policies/upstreams/') && method === 'PATCH') {
    const name = decodeURIComponent(path.split('/')[4] ?? '');
    const upstream = (mockDb.config.upstreams ?? []).find((u: any) => u.name === name);
    if (!upstream) throw new Error('upstream not found');
    upstream.cfg = upstream.cfg ?? {};
    if (body.rpm === null || body.rpm === '') upstream.cfg.rate_limit = undefined;
    else if (typeof body.rpm === 'number') upstream.cfg.rate_limit = { requests_per_minute: body.rpm };
    if (body.concurrency === null || body.concurrency === '') upstream.cfg.concurrency = undefined;
    else if (typeof body.concurrency === 'number') upstream.cfg.concurrency = body.concurrency;
    return { ok: true, upstream: { name } } as unknown as T;
  }
  if (path.startsWith('/api/policies/nodes/') && method === 'PATCH') {
    const name = decodeURIComponent(path.split('/')[4] ?? '');
    const node = (mockDb.config.nodes ?? []).find((n: any) => n.name === name);
    if (!node) throw new Error('node not found');
    if (typeof body.softCap === 'number') node.softCap = body.softCap;
    if (typeof body.enabled === 'boolean') node.enabled = body.enabled;
    return { ok: true, node } as unknown as T;
  }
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

  if (path === '/api/pair/status' && method === 'GET') {
    return {
      configured: true,
      prefix: 'ocproxy-adm',
      local: true,
      url: 'http://127.0.0.1:7410',
      tailscale: null,
      tunnel: null,
      pairing_available: true,
    } as unknown as T;
  }
  if (path === '/api/pair/mint' && method === 'POST') {
    return { nonce: 'mock-nonce', expires_at: new Date(Date.now() + 300_000).toISOString() } as unknown as T;
  }
  if (path === '/api/pair/token' && method === 'POST') {
    return {
      ok: true,
      prefix: 'ocproxy-adm',
      token: body.token || 'mock-admin-token',
      shown_once: !body.token,
    } as unknown as T;
  }
  if (path === '/api/config/validate' && method === 'GET') {
    return { ok: true, valid: true } as unknown as T;
  }
  if (path === '/api/config/key') {
    const key = String(body.key ?? new URL(`http://localhost${path}`).searchParams.get('key') ?? '');
    const parts = key.split('.');
    let cur: any = mockDb.config;
    for (const part of parts) cur = cur?.[part];
    if (method === 'GET') return { key, value: cur ?? null } as unknown as T;
    if (method === 'POST') {
      let target: any = mockDb.config;
      for (const part of parts.slice(0, -1)) target = target[part] ??= {};
      target[parts[parts.length - 1]] = body.value;
      return { key, value: body.value } as unknown as T;
    }
    if (method === 'DELETE') {
      let target: any = mockDb.config;
      for (const part of parts.slice(0, -1)) target = target?.[part];
      if (target) delete target[parts[parts.length - 1]];
      return { key, present: cur !== undefined } as unknown as T;
    }
  }
  if (path === '/api/failover' && method === 'GET') {
    return { enabled: true, max_retries: 3, fallback_chain: [], circuit_breakers: [] } as unknown as T;
  }
  if (path === '/api/failover' && method === 'POST') {
    Object.assign(mockDb.config, { failover: body });
    return { ok: true, failover: body } as unknown as T;
  }
  if (path === '/api/service/autostart' && method === 'GET') {
    return { enabled: false } as unknown as T;
  }
  if (path === '/api/service/autostart' && method === 'POST') {
    return { ok: true, enabled: Boolean(body.enabled) } as unknown as T;
  }
  if (path === '/api/settings' && method === 'GET') {
    return {
      port: mockDb.config.port,
      host: mockDb.config.host,
      metrics: mockDb.config.metrics,
      session_ttl_ms: mockDb.config.session_ttl_ms ?? null,
      session_ttl_default_ms: 43_200_000,
      session_ttl_remote_ms: (mockDb.config as any).session_ttl_remote_ms ?? null,
      session_max_age_ms: (mockDb.config as any).session_max_age_ms ?? null,
      session_max: (mockDb.config as any).session_max ?? null,
      revoke_on_unexpose: (mockDb.config as any).revoke_on_unexpose === true,
      cors_origins: (mockDb.config as any).cors_origins ?? [],
      tools_mode: (mockDb.config as any).tools_mode ?? 'merge',
      catalog_url: (mockDb.config as any).catalog_url ?? null,
      expose_tailscale: (mockDb.config as any).expose_tailscale !== false,
      expose_cloudflared: (mockDb.config as any).expose_cloudflared !== false,
    } as unknown as T;
  }
  if (path === '/api/settings' && method === 'POST') {
    Object.assign(mockDb.config, body);
    return { ok: true } as unknown as T;
  }

  if (path === '/openai/v1/chat/completions' && method === 'POST') {
    const model = body.model || 'claude-3-5-sonnet-20241022';
    const content = `Mock reply from ocproxy routing model [${model}]. Your prompt was received successfully and routed through upstream provider.`;
    return {
      id: `chatcmpl-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 42, completion_tokens: 38, total_tokens: 80 },
    } as unknown as T;
  }

  throw new Error(`Unhandled mock route: ${method} ${path}`);
}

export const api = {
  getSession: () => apiFetch<{ csrf: string }>('/api/session'),
  /** Ends this browser's session on the server (POST /logout), not just the page. */
  logout: async (): Promise<void> => {
    if (USE_MOCK) return;
    await apiRequest('/logout', { method: 'POST' });
  },
  getSessions: () =>
    apiFetch<{
      sessions: Array<{
        id: string;
        created: number;
        seen: number;
        requests: number;
        label: string;
        surface?: string;
        host?: string;
        current: boolean;
      }>;
      max: number;
      presets: number[];
    }>('/api/sessions'),
  setSessionMax: (max: number) =>
    apiFetch<{ ok: boolean; max: number }>('/api/sessions/limit', { method: 'POST', body: JSON.stringify({ max }) }),
  revokeSession: (id: string) => apiFetch<{ ok: boolean }>(`/api/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () => apiFetch<{ ok: boolean }>('/api/sessions/revoke-others', { method: 'POST' }),
  revokeSessionsByHost: (host: string) =>
    apiFetch<{ ok: boolean; revoked: number; signed_out: boolean }>('/api/sessions/revoke-host', {
      method: 'POST',
      body: JSON.stringify({ host }),
    }),
  revokeSessionsInScope: (surface: 'remote' | 'cloudflared' | 'tailscale' | 'outside') =>
    apiFetch<{ ok: boolean; revoked: number; signed_out: boolean }>('/api/sessions/revoke-surface', {
      method: 'POST',
      body: JSON.stringify({ surface }),
    }),
  getStatus: () => apiFetch<any>('/api/status'),
  getConfig: () => apiFetch<any>('/api/config'),
  listTokens: () => apiFetch<{ tokens: TokenView[] }>('/api/tokens'),
  getToken: (name: string) => apiFetch<TokenView>(`/api/tokens/${encodeURIComponent(name)}`),
  createToken: (data: { name: string; upstreams?: string[]; expires?: string }) =>
    apiFetch<{ name: string; token: string; expires: string; upstreams: string[]; upstreams_defaulted: boolean }>(
      '/api/tokens',
      { method: 'POST', body: JSON.stringify(data) },
    ),
  updateToken: (name: string, patch: TokenPatch) =>
    apiFetch<{ ok: boolean; token: TokenView }>(`/api/tokens/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  renameToken: (name: string, to: string) =>
    apiFetch<{ ok: boolean; token: TokenView }>(`/api/tokens/${encodeURIComponent(name)}/rename`, {
      method: 'POST',
      body: JSON.stringify({ to }),
    }),
  getAudit: (name?: string) =>
    apiFetch<{ audit: AuditRow[] }>(`/api/audit${name ? `?name=${encodeURIComponent(name)}` : ''}`),
  deleteToken: (name: string) =>
    apiFetch<{ ok: boolean }>(`/api/tokens/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  rotateToken: (name: string, graceHours = 24) =>
    apiFetch<{ name: string; token: string; prefix: string; grace_expires_at: string | null }>(
      `/api/tokens/${encodeURIComponent(name)}/rotate`,
      { method: 'POST', body: JSON.stringify({ grace_hours: graceHours }) },
    ),
  getUpstreams: () => apiFetch<any>('/api/upstreams'),
  getUpstream: (name: string) => apiFetch<UpstreamInfo>(`/api/upstreams/${encodeURIComponent(name)}`),
  createUpstream: (data: any) => apiFetch<any>('/api/upstreams', { method: 'POST', body: JSON.stringify(data) }),
  clearInspector: () => apiFetch<any>('/api/inspector', { method: 'DELETE' }),
  clearLogs: (name: string) => apiFetch<any>(`/api/logs?name=${encodeURIComponent(name)}`, { method: 'DELETE' }),
  getConfigKey: (key: string) => apiFetch<any>(`/api/config/key?key=${encodeURIComponent(key)}`),
  setConfigKey: (key: string, value: unknown) =>
    apiFetch<any>('/api/config/key', { method: 'POST', body: JSON.stringify({ key, value }) }),
  unsetConfigKey: (key: string) =>
    apiFetch<any>('/api/config/key', { method: 'DELETE', body: JSON.stringify({ key }) }),
  validateConfig: () => apiFetch<any>('/api/config/validate'),
  getAutostart: () => apiFetch<any>('/api/service/autostart'),
  setAutostart: (enabled: boolean) =>
    apiFetch<any>('/api/service/autostart', { method: 'POST', body: JSON.stringify({ enabled }) }),
  tunnelLogin: () => apiFetch<any>('/api/tunnel/login', { method: 'POST' }),
  tailscaleLogin: () => apiFetch<any>('/api/tailscale/login', { method: 'POST' }),
  updateUpstream: (name: string, patch: UpstreamPatch) =>
    apiFetch<{ ok: boolean; upstream: UpstreamInfo }>(`/api/upstreams/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteUpstream: (name: string) => apiFetch<any>(`/api/upstreams/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  setDefaultUpstream: (name: string) =>
    apiFetch<any>(`/api/upstreams/${encodeURIComponent(name)}/default`, { method: 'POST' }),
  clearDefaultUpstream: (name: string) =>
    apiFetch<any>(`/api/upstreams/${encodeURIComponent(name)}/default`, { method: 'DELETE' }),
  testUpstream: (name: string) =>
    apiFetch<UpstreamHealth>(`/api/upstreams/${encodeURIComponent(name)}/test`, { method: 'POST' }),
  getNodes: () => apiFetch<any>('/api/nodes'),
  createNode: (data: {
    name: string;
    url: string;
    cap?: number;
    label?: string;
    token?: string;
  }) => apiFetch<any>('/api/nodes', { method: 'POST', body: JSON.stringify(data) }),
  updateNode: (
    name: string,
    data: {
      url?: string;
      label?: string | null;
      cap?: number;
      token?: string | null;
      enabled?: boolean;
    },
  ) => apiFetch<any>(`/api/nodes/${encodeURIComponent(name)}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteNode: (name: string) => apiFetch<any>(`/api/nodes/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  enableNode: (name: string) => apiFetch<any>(`/api/nodes/${encodeURIComponent(name)}/enable`, { method: 'POST' }),
  disableNode: (name: string) => apiFetch<any>(`/api/nodes/${encodeURIComponent(name)}/disable`, { method: 'POST' }),
  probeNode: (name?: string) =>
    apiFetch<any>(name ? `/api/nodes/${encodeURIComponent(name)}/probe` : '/api/nodes/probe', { method: 'POST' }),
  wakeNode: (name?: string) =>
    apiFetch<any>(name ? `/api/nodes/${encodeURIComponent(name)}/wake` : '/api/nodes/wake', { method: 'POST' }),
  resetNode: (name?: string) =>
    apiFetch<any>(name ? `/api/nodes/${encodeURIComponent(name)}/reset` : '/api/nodes/reset', {
      method: 'POST',
    }),
  enrollNode: (data: { enrollment: string; name?: string; cap?: number }) =>
    apiFetch<{ ok: boolean; created?: boolean; updated?: boolean; node: unknown }>('/api/nodes/enroll', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getNodeTokens: () =>
    apiFetch<{
      links: Array<{
        name: string;
        prefix: string;
        upstreams: string[];
        scopes: string[];
        allowed_models?: string[];
        denied_models?: string[];
        rate_limit_rpm?: number;
        last_used_at: number | null;
        issued_at: string | null;
        expires_at: string | null;
      }>;
    }>('/api/node-links'),
  createNodeToken: (data: {
    name?: string;
    url?: string;
    upstreams?: string[];
    label?: string;
    expires?: string;
  }) =>
    apiFetch<{
      name: string;
      token: string;
      enrollment: string;
      url: string;
      prefix: string;
      issued_at: string;
      expires_at: string;
      host_id: string;
    }>('/api/node-links', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  rotateNodeToken: (name: string, data?: { url?: string; upstreams?: string[]; label?: string; expires?: string }) =>
    apiFetch<{
      name: string;
      token: string;
      enrollment: string;
      url: string;
      prefix: string;
      issued_at: string;
      expires_at: string;
      host_id: string;
      from: string;
    }>(`/api/node-links/${encodeURIComponent(name)}/rotate`, {
      method: 'POST',
      body: JSON.stringify(data ?? {}),
    }),
  deleteNodeToken: (name: string) =>
    apiFetch<{ ok: boolean }>(`/api/node-links/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  getModels: () => apiFetch<any>('/api/models'),
  listModelsForToken: async (token: string) => {
    const res = await fetch('/openai/v1/models', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(typeof err.error === 'string' ? err.error : JSON.stringify(err.error || res.statusText));
    }
    return res.json() as Promise<{ data?: Array<{ id: string; owned_by?: string }> }>;
  },
  getModelsRich: (refresh = false) => apiFetch<any>(`/api/models?rich=1${refresh ? '&refresh=1' : ''}`),
  getModelsMesh: (refresh = false) =>
    apiFetch<{
      at: number;
      stale: boolean;
      entries: Array<{
        providerType: string;
        modelId: string;
        backends: Array<{ kind: 'local'; upstream: string } | { kind: 'node'; node: string; upstream: string }>;
        info?: Record<string, unknown>;
      }>;
      nodes: Array<{ name: string; ok: boolean; error?: string; stale: boolean; model_count: number }>;
      upstreams: unknown[];
    }>(`/api/models?mesh=1${refresh ? '&refresh=1' : ''}`),
  getEgress: () => apiFetch<any>('/api/egress'),
  addEgress: (eurl: string) => apiFetch<any>('/api/egress', { method: 'POST', body: JSON.stringify({ url: eurl }) }),
  replaceEgress: (from: string, to: string) =>
    apiFetch<any>('/api/egress', { method: 'POST', body: JSON.stringify({ replace: { from, to } }) }),
  removeEgress: (eurl: string) => apiFetch<any>(`/api/egress?url=${encodeURIComponent(eurl)}`, { method: 'DELETE' }),
  resetEgress: () => apiFetch<any>('/api/egress', { method: 'POST', body: JSON.stringify({ reset: true }) }),
  probeEgress: (eurl?: string) =>
    apiFetch<any>('/api/egress/probe', {
      method: 'POST',
      body: JSON.stringify(eurl ? { url: eurl } : {}),
    }),
  getUsage: () => apiFetch<any>('/api/usage'),
  getFailover: () => apiFetch<any>('/api/failover'),
  saveFailover: (data: any) => apiFetch<any>('/api/failover', { method: 'POST', body: JSON.stringify(data) }),
  getInspectorTraces: () => apiFetch<any>('/api/inspector'),
  replayInspectorTrace: (id: string) =>
    apiFetch<any>('/api/inspector/replay', { method: 'POST', body: JSON.stringify({ id }) }),
  exportConfig: () => apiFetch<any>('/api/export'),
  getBackupBundles: () =>
    apiFetch<{
      local: boolean;
      bundles: Array<{ name: string; default: boolean; sensitive: boolean; available: boolean; summary: string }>;
    }>('/api/backup'),
  exportBackup: async (bundles: string[], password?: string) => {
    if (USE_MOCK) {
      return { blob: new Blob(['mock backup']), filename: 'ocproxy-backup-mock.zip', encrypted: Boolean(password) };
    }
    const res = await apiRequest('/api/backup/export', {
      method: 'POST',
      body: JSON.stringify({ bundles, password: password || undefined }),
    });
    const disposition = res.headers.get('content-disposition') ?? '';
    return {
      blob: await res.blob(),
      filename: disposition.match(/filename="([^"]+)"/)?.[1] ?? 'ocproxy-backup.zip',
      encrypted: res.headers.get('x-ocproxy-backup-encrypted') === '1',
    };
  },
  importBackup: (body: { data: string; password?: string; only?: string[]; apply: boolean }) =>
    apiFetch<{
      created: string;
      ocproxy: string;
      bundles: string[];
      encrypted: boolean;
      plan: Array<{ name: string; bundle: string; action: 'create' | 'overwrite' | 'unchanged'; size: number }>;
      applied: boolean;
      written?: number;
      unchanged?: number;
      safety?: string | null;
      restart_suggested?: boolean;
    }>('/api/backup/import', { method: 'POST', body: JSON.stringify(body) }),
  importConfig: (config: unknown, options: { replace?: boolean; dryRun?: boolean } = {}) =>
    apiFetch<{ ok: boolean; dry_run: boolean; merged: boolean; changed: string[]; kept: string[] }>('/api/import', {
      method: 'POST',
      body: JSON.stringify({ config, replace: options.replace === true, dry_run: options.dryRun === true }),
    }),
  getLogs: (name: string, lines = 300) => apiFetch<any>(`/api/logs?name=${name}&lines=${lines}`),
  controlService: (name: string, action: 'start' | 'stop' | 'restart') =>
    apiFetch<any>('/api/service', { method: 'POST', body: JSON.stringify({ name, action }) }),
  getContextBudget: () => apiFetch<ContextBudget>('/api/context'),
  saveContextBudget: (data: Partial<Omit<ContextBudget, 'configured' | 'strategies'>>) =>
    apiFetch<ContextBudget>('/api/context', { method: 'POST', body: JSON.stringify(data) }),
  resetContextBudget: () => apiFetch<ContextBudget>('/api/context', { method: 'DELETE' }),
  getTokenContext: (name: string) => apiFetch<TokenContext>(`/api/context?token=${encodeURIComponent(name)}`),
  saveTokenContext: (name: string, patch: { [K in keyof ContextOverride]?: ContextOverride[K] | null }) =>
    apiFetch<TokenContext>(`/api/context?token=${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  resetTokenContext: (name: string) =>
    apiFetch<TokenContext>(`/api/context?token=${encodeURIComponent(name)}`, { method: 'DELETE' }),
  getPolicies: () => apiFetch<any>('/api/policies'),
  addRule: (patch: RulePatch) =>
    apiFetch<{ ok: true; rule: PolicyRule; position: number }>('/api/rules', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  updateRule: (id: string, patch: RulePatch) =>
    apiFetch<{ ok: true; rule: PolicyRule; before: PolicyRule }>(`/api/rules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  moveRule: (id: string, to: number) =>
    apiFetch<{ ok: true; from: number; to: number }>(`/api/rules/${encodeURIComponent(id)}/move`, {
      method: 'POST',
      body: JSON.stringify({ to }),
    }),
  removeRule: (id: string) =>
    apiFetch<{ ok: true; remaining?: number }>(`/api/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setTokenPolicy: (name: string, data: Record<string, unknown>) =>
    apiFetch<any>(`/api/policies/tokens/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  setUpstreamPolicy: (name: string, data: Record<string, unknown>) =>
    apiFetch<any>(`/api/policies/upstreams/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  setNodePolicy: (name: string, data: Record<string, unknown>) =>
    apiFetch<any>(`/api/policies/nodes/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  getExpose: () => apiFetch<any>('/api/expose'),
  setExposeMode: (mode: string) => apiFetch<any>('/api/expose', { method: 'POST', body: JSON.stringify({ mode }) }),
  getTunnel: () => apiFetch<any>('/api/tunnel'),
  getTunnelChecks: () =>
    apiFetch<{ checks: Array<{ name: string; ok: boolean; detail: string }> }>('/api/tunnel/checks'),
  controlTunnel: (action: string, extra: Record<string, string | boolean> = {}) =>
    apiFetch<any>('/api/tunnel', { method: 'POST', body: JSON.stringify({ action, ...extra }) }),
  getTailscale: () => apiFetch<any>('/api/tailscale'),
  controlTailscale: (action: string, extra: Record<string, string | boolean> = {}) =>
    apiFetch<any>('/api/tailscale', { method: 'POST', body: JSON.stringify({ action, ...extra }) }),
  getCors: () => apiFetch<any>('/api/cors'),
  saveCors: (data: { action?: string; origin?: string; origins?: string[] }) =>
    apiFetch<any>('/api/cors', { method: 'POST', body: JSON.stringify(data) }),
  getSettings: () => apiFetch<any>('/api/settings'),
  getPairing: () => apiFetch<any>('/api/pair/status'),
  mintPairing: () => apiFetch<any>('/api/pair/mint', { method: 'POST' }),
  setPairToken: (token: string) =>
    apiFetch<any>('/api/pair/token', { method: 'POST', body: JSON.stringify({ token }) }),
  saveSettings: (data: any) => apiFetch<any>('/api/settings', { method: 'POST', body: JSON.stringify(data) }),
  chatCompletion: (token: string, data: any, opts?: { pinNode?: string }) => {
    if (USE_MOCK) {
      return handleMockRequest<any>('/openai/v1/chat/completions', { method: 'POST', body: JSON.stringify(data) });
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
    if (opts?.pinNode) headers['x-ocproxy-pin-node'] = opts.pinNode;
    return fetch('/openai/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    }).then(async (res) => {
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(typeof err.error === 'string' ? err.error : JSON.stringify(err.error));
      }
      return res.json();
    });
  },

  /**
   * Streaming variant of `chatCompletion`. Consumes the SSE body itself and
   * invokes `onToken` for every assistant delta so the UI can render tokens
   * as they arrive. Resolves with the full text once the stream closes.
   */
  chatCompletionStream: async (
    token: string,
    data: any,
    onToken?: (delta: string, full: string) => void,
    opts?: { pinNode?: string },
  ): Promise<string> => {
    if (USE_MOCK) {
      const res = handleMockRequest<any>('/openai/v1/chat/completions', { method: 'POST', body: JSON.stringify(data) });
      const text = res?.choices?.[0]?.message?.content ?? '';
      onToken?.(text, text);
      return text;
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      Accept: 'text/event-stream',
    };
    if (opts?.pinNode) headers['x-ocproxy-pin-node'] = opts.pinNode;
    const res = await fetch('/openai/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(typeof err.error === 'string' ? err.error : JSON.stringify(err.error));
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      const json = await res.json().catch(() => null);
      const text = json?.choices?.[0]?.message?.content ?? JSON.stringify(json, null, 2);
      onToken?.(text, text);
      return text;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';

    const handleEvent = (payload: string): void => {
      if (payload === '[DONE]') return;
      try {
        const chunk = JSON.parse(payload);
        // OpenAI-style delta; tolerate Anthropic-style content blocks.
        const delta =
          chunk?.choices?.[0]?.delta?.content ?? chunk?.choices?.[0]?.message?.content ?? chunk?.delta?.text ?? '';
        if (typeof delta === 'string' && delta) {
          full += delta;
          onToken?.(delta, full);
        }
      } catch {
        // Ignore keep-alive or malformed lines.
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep = buffer.indexOf('\n');
      while (sep !== -1) {
        const line = buffer.slice(0, sep).replace(/\r$/, '');
        buffer = buffer.slice(sep + 1);
        sep = buffer.indexOf('\n');
        if (line.startsWith('data:')) handleEvent(line.slice(5).trim());
      }
    }
    if (buffer.startsWith('data:')) handleEvent(buffer.slice(5).trim());
    return full;
  },

  subscribeEvents,
};
