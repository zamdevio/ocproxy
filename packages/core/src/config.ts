import { z } from 'zod';
import type { RuntimeAdapters } from './runtime/contracts';

export const ContextSchema = z.object({
  enabled: z.boolean().default(true),
  strategy: z.enum(['passthrough', 'drop-tool-results', 'trim-oldest', 'truncate-middle']).default('passthrough'),
  max_tokens: z.number().optional(),
  reserve_output: z.number().default(1024),
  safety_margin: z.number().default(256),
  keep_turns: z.number().default(3),
  keep_tail: z.number().default(8),
});

export const UpstreamSchema = z.object({
  type: z.enum([
    'opencode-free',
    'opencode-go',
    'opencode-console',
    'openai',
    'anthropic',
    'google',
    'openai-compatible',
  ]),
  base_url: z.string().optional(),
  api_key: z.string().optional(),
  session: z.string().optional(),
  requires_session: z.boolean().optional(),
  rate_limit: z.object({ requests_per_minute: z.number().optional() }).optional(),
  concurrency: z.number().optional(),
  weight: z.number().optional(),
  context_window: z.number().optional(),
});

export const ClientSchema = z
  .object({
    token: z.string().optional(),
    token_hash: z.string().optional(),
    token_prefix: z.string().optional(),
    upstream: z.string().optional(),
    upstreams: z.array(z.string()).optional(),
    protocol: z.enum(['openai', 'anthropic', 'google']).default('openai'),
    rate_limit: z.object({ requests_per_minute: z.number().optional() }).optional(),
    allowed_models: z.array(z.string()).optional(),
    denied_models: z.array(z.string()).optional(),
    max_body_bytes: z.number().optional(),
    expires_at: z.union([z.string(), z.literal('never')]).optional(),
    context: ContextSchema.partial().optional(),
  })
  .refine((client) => Boolean(client.token || client.token_hash), {
    message: 'client needs token or token_hash',
  });

export const RuleSchema = z.object({
  id: z.string(),
  match: z
    .object({
      model: z.string().optional(),
      client: z.string().optional(),
    })
    .default({}),
  action: z.enum(['allow', 'deny', 'limit']),
  limit: z
    .object({
      rpm: z.number().optional(),
      max_output_tokens: z.number().optional(),
    })
    .optional(),
});

export const ConfigSchema = z.object({
  schema_version: z.number().default(1),
  port: z.number().default(7410),
  host: z.string().default('127.0.0.1'),
  proxy_token: z.string().nullable().default(null),
  upstream_base: z.string().default('https://opencode.ai/inference/openai/v1'),
  catalog_url: z.string().optional(),
  tools_mode: z.enum(['merge', 'template', 'client']).default('merge'),
  session_ttl_ms: z.number().default(1_800_000),
  allowed_models: z.array(z.string()).default([]),
  identity: z.record(z.any()).optional(),
  egress: z.string().default('direct'),
  upstreams: z.record(UpstreamSchema).default({}),
  clients: z.record(ClientSchema).default({}),
  defaults: z
    .object({ upstream: z.string().optional(), protocol: z.string().optional(), log_level: z.string().optional() })
    .optional(),
  ui: z
    .object({
      token: z.string().optional(),
      token_hash: z.string().optional(),
      token_prefix: z.string().optional(),
      token_expires_at: z.string().optional(),
      port: z.number().optional(),
      expose: z.boolean().optional(),
      session_ttl_ms: z.number().optional(),
      metrics: z.boolean().optional(),
    })
    .optional(),
  rules: z.array(RuleSchema).default([]),
  context: ContextSchema.optional(),
  nodes: z
    .object({
      enabled: z.boolean().default(true),
      sticky_ttl_ms: z.number().default(600_000),
      cooldown_ms: z.number().default(60_000),
      soft_cap_default: z.number().default(150),
      retries: z.number().default(2),
    })
    .optional(),
  cloudflared: z.record(z.any()).optional(),
  expose: z.object({ mode: z.enum(['local', 'tailscale', 'cloudflared']).default('local') }).optional(),
});

export type Config = z.infer<typeof ConfigSchema>;
export type ClientConfig = z.infer<typeof ClientSchema>;
export type UpstreamConfig = z.infer<typeof UpstreamSchema>;
export type RuleConfig = z.infer<typeof RuleSchema>;

export function loadConfig(filePath: string, runtime: RuntimeAdapters): Config {
  const raw: Record<string, unknown> = runtime.fs.exists(filePath) ? JSON.parse(runtime.fs.readText(filePath)) : {};
  const env = runtime.system.env;

  const port = env('PORT');
  if (port) raw.port = Number(port);
  const host = env('HOST');
  if (host) raw.host = host;
  const proxyToken = env('PROXY_TOKEN');
  if (proxyToken) raw.proxy_token = proxyToken;
  const toolsMode = env('TOOLS_MODE');
  if (toolsMode) raw.tools_mode = toolsMode;
  const sessionTtl = env('SESSION_TTL_MS');
  if (sessionTtl) raw.session_ttl_ms = Number(sessionTtl);
  const egress = env('EGRESS');
  if (egress) raw.egress = egress;

  const parsed = ConfigSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Invalid config: ${parsed.error.message}`);
  return parsed.data;
}

export function saveConfig(filePath: string, cfg: Config, runtime: RuntimeAdapters): void {
  const dir = runtime.path.dirname(filePath);
  runtime.fs.mkdirp(dir);
  runtime.fs.writeText(filePath, `${JSON.stringify(cfg, null, 2)}\n`);
}
