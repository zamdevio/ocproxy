/** In-memory mock state and helpers for `VITE_USE_MOCK=true` previews. */
import { type FormatEntry, UPSTREAM_FORMATS, type UpstreamFormat } from '../types';
import type { AuditRow, PolicyRule, RulePatch, TokenView } from '../types';

/** Declared formats start untested; only a real probe earns `passed`. */
export function mockFormats(raw: unknown, previous: FormatEntry[] = []): FormatEntry[] | undefined {
  if (raw === null) return undefined;
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const stored = new Map(previous.map((entry) => [entry.type, entry]));
  const out: FormatEntry[] = [];
  for (const entry of raw) {
    const row = (entry ?? {}) as Record<string, unknown>;
    const type = String(row.type);
    if (!(UPSTREAM_FORMATS as readonly string[]).includes(type) || seen.has(type)) {
      throw new Error(`format must be one of: ${UPSTREAM_FORMATS.join(', ')} (no duplicates)`);
    }
    seen.add(type);
    const prior = stored.get(type as UpstreamFormat);
    const base_url = 'base_url' in row ? (row.base_url ? String(row.base_url) : null) : prior?.base_url;
    out.push({
      type: type as UpstreamFormat,
      probe: prior?.probe ?? 'untested',
      ...(base_url ? { base_url } : {}),
    });
  }
  return out;
}

export const UPSTREAM_TYPES = [
  'opencode-free',
  'opencode-go',
  'opencode-console',
  'openai',
  'anthropic',
  'google',
  'openai-compatible',
];
export const CONTEXT_STRATEGIES = ['passthrough', 'drop-tool-results', 'trim-oldest', 'truncate-middle'];

export const csrfToken = 'ocp_csrf_token_mock_99a8f';

export interface ClientConfig {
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

export interface MockDb {
  status: {
    version: string;
    platform: string;
    os?: { family: string | null; distro: string | null; label: string };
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
    failover: { enabled: boolean; max_retries: number };
    storage?: {
      inspector?: { enabled?: boolean; trace_cap?: number | null };
      retention?: { usage?: string; logs?: string; audit?: string; inspector?: string };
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
  tailscaleState: Record<string, any>;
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
  sessionMax: number;
}

// In-memory mock database state
export const mockDb: MockDb = {
  status: {
    version: '0.9.4-beta',
    platform: 'darwin-arm64',
    os: { family: 'macos', distro: null, label: 'macOS' },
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
    failover: { enabled: true, max_retries: 3 },
    storage: { inspector: { enabled: false } },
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
  tailscaleState: {
    installed: true,
    state: 'Running',
    device: 'ocproxy-dev',
    ip: '100.64.0.1',
    tailnet: 'tail1234.ts.net',
    serve: null,
    serve_url: null,
    serve_port: 7410,
    serve_matches_port: true,
    stale_serve: [],
    proxy: {
      running: true,
      host: '127.0.0.1',
      port: 7410,
      configured_host: '127.0.0.1',
      rebind_suggested: false,
      direct_tailnet: false,
      tailnet_stale: false,
    },
  },
  sessions: [
    {
      id: 'ses_local',
      created: Date.now() - 3_600_000,
      seen: Date.now() - 60_000,
      requests: 12,
      label: 'Mozilla/5.0 (local)',
      surface: 'local',
      host: '127.0.0.1:7410',
      current: true,
    },
  ],
  sessionMax: 5,
};

export const mockAudit: AuditRow[] = [
  { time: '2026-12-01T10:00:00.000Z', action: 'token.created', subject: 'cursor-agent', actor: 'cli', detail: '' },
];

export function mockUpstreamInfo(u: any) {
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
    formats: Array.isArray(cfg.formats) ? cfg.formats : [],
    catalog_url: cfg.catalog_url ?? null,
    cfg: { ...cfg, api_key: undefined, session: undefined, headers },
  };
}

export function mockRule(rule: PolicyRule, patch: RulePatch): PolicyRule {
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

export function mockAuditPush(action: string, subject: string, detail: string): void {
  mockAudit.push({ time: new Date().toISOString(), action, subject, actor: 'dashboard', detail });
}

function mockTokenFormats(client: { upstreams?: string[]; upstream?: string }): string[] {
  const names = client.upstreams ?? (client.upstream ? [client.upstream] : []);
  const inherited = new Set<string>();
  for (const name of names) {
    const upstream = mockDb.config.upstreams.find((item: { name?: string }) => item?.name === name);
    const formats = Array.isArray(upstream?.cfg?.formats) ? upstream.cfg.formats : [];
    if (formats.length === 0) {
      if (upstream?.cfg?.type === 'anthropic') inherited.add('anthropic');
      else if (upstream?.cfg?.type === 'google') inherited.add('gemini');
      else if (upstream) inherited.add('openai');
      continue;
    }
    for (const entry of formats) {
      if (entry?.probe === 'passed' && typeof entry.type === 'string') inherited.add(entry.type);
    }
  }
  return [...inherited];
}

export function mockTokenView(name: string, client: any): TokenView {
  const rpm = typeof client.rate_limit === 'number' ? client.rate_limit : client.rate_limit?.requests_per_minute;
  return {
    name,
    prefix: client.token_prefix ?? null,
    last_used: null,
    scopes: client.scopes ?? ['proxy'],
    protocol: client.protocol ?? 'openai',
    formats: mockTokenFormats(client),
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
