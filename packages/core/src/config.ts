import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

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
});

export const ClientSchema = z.object({
  token: z.string(),
  upstream: z.string().optional(),
  upstreams: z.array(z.string()).optional(),
  protocol: z.enum(['openai', 'anthropic', 'google']).default('openai'),
  rate_limit: z.object({ requests_per_minute: z.number().optional() }).optional(),
  allowed_models: z.array(z.string()).optional(),
  denied_models: z.array(z.string()).optional(),
  max_body_bytes: z.number().optional(),
});

export const ConfigSchema = z.object({
  port: z.number().default(8788),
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
  ui: z.object({ token: z.string().optional() }).optional(),
  cloudflared: z.record(z.any()).optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(filePath: string): Config {
  const raw = fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, 'utf8')) : {};
  // env overrides
  if (process.env.PORT) raw.port = Number(process.env.PORT);
  if (process.env.HOST) raw.host = process.env.HOST;
  if (process.env.PROXY_TOKEN) raw.proxy_token = process.env.PROXY_TOKEN;
  if (process.env.TOOLS_MODE) raw.tools_mode = process.env.TOOLS_MODE;
  if (process.env.SESSION_TTL_MS) raw.session_ttl_ms = Number(process.env.SESSION_TTL_MS);
  if (process.env.EGRESS) raw.egress = process.env.EGRESS;
  const parsed = ConfigSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Invalid config: ${parsed.error.message}`);
  return parsed.data;
}

export function saveConfig(filePath: string, cfg: Config): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(filePath, JSON.stringify(cfg, null, 2), { mode: 0o600 });
}
