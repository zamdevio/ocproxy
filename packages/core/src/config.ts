import { z } from 'zod';
import { CONFIG_SCHEMA_VERSION, migrateConfigRaw, upstreamIdFromName } from './migrations';
import { failoverFile } from './paths';
import { assertPrivateFile } from './permissions';
import type { RuntimeAdapters } from './runtime/contracts';
import { applySecrets, readSecrets, secretsFileFor } from './secrets';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Runtime-only overlays. Generic names such as PORT stay out so a shell cannot rewrite stored config. */
function applyEnvOverrides(raw: Record<string, unknown>, runtime: RuntimeAdapters): void {
  const env = runtime.system.env;
  const port = env('OCPROXY_PORT');
  if (port) raw.port = Number(port);
  const host = env('OCPROXY_HOST');
  if (host) raw.host = host;
  const toolsMode = env('OCPROXY_TOOLS_MODE');
  if (toolsMode) raw.tools_mode = toolsMode;
  const sessionTtl = env('OCPROXY_SESSION_TTL_MS');
  if (sessionTtl) raw.session_ttl_ms = Number(sessionTtl);
  const egress = env('OCPROXY_EGRESS');
  if (egress) raw.egress = egress;
}

export const ContextSchema = z.object({
  enabled: z.boolean().default(true),
  strategy: z.enum(['passthrough', 'drop-tool-results', 'trim-oldest', 'truncate-middle']).default('passthrough'),
  max_tokens: z.number().optional(),
  reserve_output: z.number().default(1024),
  safety_margin: z.number().default(256),
  keep_turns: z.number().default(3),
  keep_tail: z.number().default(8),
});

export const ACCESS_CAPABILITIES = [
  'view',
  'manage-data',
  'manage-upstreams',
  'manage-tokens',
  'manage-exposure',
  'manage-settings',
] as const;

export type AccessCapability = (typeof ACCESS_CAPABILITIES)[number];

const AccessCapabilitySchema = z.object({
  view: z.boolean().optional(),
  'manage-data': z.boolean().optional(),
  'manage-upstreams': z.boolean().optional(),
  'manage-tokens': z.boolean().optional(),
  'manage-exposure': z.boolean().optional(),
  'manage-settings': z.boolean().optional(),
});

export const AccessSurfaceSchema = z.object({
  tailscale: AccessCapabilitySchema.optional(),
  cloudflared: AccessCapabilitySchema.optional(),
  outside: AccessCapabilitySchema.optional(),
});

export type AccessSurface = keyof z.infer<typeof AccessSurfaceSchema>;

export const UPSTREAM_ID_RE = /^[a-z0-9]+$/;

/** Wire formats an upstream can speak and their probe verdict. */
export const FORMAT_TYPES = ['openai', 'anthropic', 'gemini'] as const;
export const PROBE_STATES = ['untested', 'passed', 'failed'] as const;
export const SESSION_MODES = ['auto', 'static', 'off'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];
export const FormatSchema = z.object({
  type: z.enum(FORMAT_TYPES),
  probe: z.enum(PROBE_STATES).default('untested'),
  /**
   * Per-wire endpoint override: set when a provider serves this format on a
   * different host/path than `base_url` (falls back to `base_url` when unset).
   */
  base_url: z.string().optional(),
});

export const UpstreamSchema = z.object({
  /** Lowercase alphanumeric model-prefix id, derived from the upstream name. */
  id: z.string().regex(UPSTREAM_ID_RE, 'provider id must be lowercase letters and digits only').optional(),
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
  /** Session affinity: auto derives/hints, static requires a session, off disables it. */
  session_mode: z.enum(SESSION_MODES).optional(),
  rate_limit: z.object({ requests_per_minute: z.number().optional() }).optional(),
  concurrency: z.number().optional(),
  context_window: z.number().optional(),
  enabled: z.boolean().optional(),
  headers: z.record(z.string()).optional(),
  /** Formats declared on this upstream, each backed by a real probe call. */
  formats: z.array(FormatSchema).optional(),
  /** Model id sent by the format probe when set. */
  default_model: z.string().optional(),
  /** Per-provider model catalog URL. The old global `catalog_url` is ignored. */
  catalog_url: z.string().optional(),
});

export const ClientSchema = z
  .object({
    token: z.string().optional(),
    token_hash: z.string().optional(),
    token_prefix: z.string().optional(),
    // Rotation grace: the previous credential keeps working until this point.
    previous_token_hash: z.string().optional(),
    previous_token_prefix: z.string().optional(),
    grace_expires_at: z.union([z.string(), z.literal('never')]).optional(),
    upstream: z.string().optional(),
    upstreams: z.array(z.string()).optional(),
    // Data-plane access on this machine (`/v1`). Unknown historical values are dropped.
    scopes: z
      .preprocess(
        (value) => {
          if (!Array.isArray(value)) return ['proxy'];
          const kept = value.filter((item) => item === 'proxy' || item === 'usage');
          return kept.length ? kept : ['proxy'];
        },
        z.array(z.enum(['proxy', 'usage'])),
      )
      .default(['proxy']),
    rate_limit: z.object({ requests_per_minute: z.number().optional() }).optional(),
    allowed_models: z.array(z.string()).optional(),
    denied_models: z.array(z.string()).optional(),
    max_body_bytes: z.number().optional(),
    expires_at: z.union([z.string(), z.literal('never')]).optional(),
    /** ISO time when this credential was minted (node session tokens). */
    issued_at: z.string().optional(),
    context: ContextSchema.partial().optional(),
    /** Free-lane tool roster for this client; unset follows the global `tools_mode`. */
    tools_mode: z.enum(['merge', 'template', 'client']).optional(),
    /**
     * Worker-minted node-session credential (`nodes rotate` / Sessions → Nodes).
     * Field name is stable in config.json.
     */
    node_link: z.boolean().optional(),
  })
  .refine((client) => Boolean(client.token || client.token_hash || client.previous_token_hash), {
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
  schema_version: z.number().default(CONFIG_SCHEMA_VERSION),
  port: z.number().default(7410),
  host: z.string().default('127.0.0.1'),
  // Origins allowed to call the data plane from a browser. Empty (default) allows
  // any origin, so local web UIs and tunnels work without configuration.
  cors_origins: z.array(z.string()).default([]),
  catalog_url: z.string().optional(),
  tools_mode: z.enum(['merge', 'template', 'client']).default('client'),
  /** Free-lane extras. `harness_prompt` (default false) adds the OpenCode harness system prompt to free-lane requests. */
  free_lane: z
    .object({
      harness_prompt: z.boolean().default(false),
    })
    .optional(),
  failover: z
    .object({
      enabled: z.boolean().default(true),
      max_retries: z.number().int().min(1).max(20).default(3),
    })
    .default({ enabled: true, max_retries: 3 }),
  session_ttl_ms: z.number().default(1_800_000),
  identity: z.record(z.any()).optional(),
  egress: z.string().default('direct'),
  upstreams: z.record(UpstreamSchema).default({}),
  clients: z.record(ClientSchema).default({}),
  defaults: z.object({ upstream: z.string().optional() }).optional(),
  ui: z
    .object({
      token: z.string().optional(),
      token_hash: z.string().optional(),
      token_prefix: z.string().optional(),
      token_expires_at: z.string().optional(),
      expose: z.boolean().optional(),
      expose_tailscale: z.boolean().optional(),
      expose_cloudflared: z.boolean().optional(),
      /** First-pair setup wizard state. Missing means already onboarded. */
      onboarded: z.boolean().optional(),
      /** Per-surface write capabilities for non-local dashboard sessions. Default: view allow, writes deny. */
      access: AccessSurfaceSchema.optional(),
      session_ttl_ms: z.number().optional(),
      /** Sliding TTL for sessions created on tailscale/cloudflared/outside; unset = session_ttl_ms. */
      session_ttl_remote_ms: z.number().positive().optional(),
      /** Absolute session cap; unset = 8 × the sliding TTL. */
      session_max_age_ms: z.number().positive().optional(),
      /** End a surface's sessions when it is unexposed (tunnel stop, tailscale off). */
      revoke_on_unexpose: z.boolean().optional(),
      session_max: z.number().int().min(1).max(50).optional(),
      metrics: z.boolean().optional(),
      /** IANA zone for dashboard clocks. Unset means the browser's local zone. */
      timezone: z.string().optional(),
    })
    .optional(),
  rules: z.array(RuleSchema).default([]),
  context: ContextSchema.optional(),
  cloudflared: z.record(z.any()).optional(),
  storage: z
    .object({
      inspector: z
        .object({
          enabled: z.boolean().default(false),
          /**
           * Newest-trace count cap. Default 200; `null` disables the count cap
           * (the retention window still applies).
           */
          trace_cap: z.number().int().positive().nullable().optional(),
        })
        .default({ enabled: false }),
      retention: z
        .object({
          usage: z.enum(['never', '7d', '14d', '30d', '90d', '6mo']).optional(),
          logs: z.enum(['never', '7d', '14d', '30d', '90d', '6mo']).optional(),
          audit: z.enum(['never', '7d', '14d', '30d', '90d', '6mo']).optional(),
          inspector: z.enum(['never', '7d', '14d', '30d', '90d', '6mo']).optional(),
        })
        .optional(),
    })
    .optional(),
});

export type Config = z.infer<typeof ConfigSchema>;
export type ClientConfig = z.infer<typeof ClientSchema>;
export type UpstreamConfig = z.infer<typeof UpstreamSchema>;
export type FormatConfig = z.infer<typeof FormatSchema>;
export type FormatType = FormatConfig['type'];
export type ProbeState = FormatConfig['probe'];
export type RuleConfig = z.infer<typeof RuleSchema>;

/**
 * Built-in upstreams. Defined in code, merged on load: they are always present
 * in the registry and cannot be removed, but every field can be overridden and
 * they can be disabled. `opencode-free` is second-class by product rule: it is
 * present but disabled until the user opts in, and it is never a default.
 */

export interface BuiltinUpstream {
  name: string;
  summary: string;
  defaults: UpstreamConfig;
}

export const BUILTIN_UPSTREAMS: BuiltinUpstream[] = [
  {
    name: 'opencode-free',
    summary: 'Free-tier OpenCode lane (opt-in, second-class, never a default)',
    defaults: {
      type: 'opencode-free',
      base_url: 'https://opencode.ai/zen/v1',
      context_window: 200_000,
      enabled: false,
    },
  },
];

export const BUILTIN_NAMES: string[] = BUILTIN_UPSTREAMS.map((builtin) => builtin.name);

export function isBuiltinUpstream(name: string): boolean {
  return BUILTIN_NAMES.includes(name);
}

export function builtinDefaults(name: string): UpstreamConfig | null {
  return BUILTIN_UPSTREAMS.find((builtin) => builtin.name === name)?.defaults ?? null;
}

/** Field-wise: compiled defaults under, user overrides on top. */
export function mergeBuiltinUpstreams(user: Record<string, UpstreamConfig>): Record<string, UpstreamConfig> {
  const merged: Record<string, UpstreamConfig> = {};
  for (const builtin of BUILTIN_UPSTREAMS) {
    merged[builtin.name] = { ...builtin.defaults, ...(user[builtin.name] ?? {}) };
  }
  for (const [name, cfg] of Object.entries(user)) {
    if (!isBuiltinUpstream(name)) merged[name] = cfg;
  }
  return merged;
}

/** Remove fields whose value equals the compiled default, keeping the user delta. */
export function stripBuiltinDefaultFields(name: string, cfg: UpstreamConfig): UpstreamConfig {
  const defaults = builtinDefaults(name);
  if (!defaults) return cfg;
  const out: Record<string, unknown> = { type: cfg.type };
  for (const [key, value] of Object.entries(cfg)) {
    if (key === 'type') continue;
    if (key === 'id' && value === upstreamIdFromName(name)) continue;
    if (key in defaults && JSON.stringify(defaults[key as keyof UpstreamConfig]) === JSON.stringify(value)) continue;
    out[key] = value;
  }
  return out as unknown as UpstreamConfig;
}

/**
 * Built-in entries collapse to their user delta on write: a value equal to the
 * compiled default is dropped, and an entry with no real override is dropped
 * entirely. The merge on load restores the same effective state.
 */
export function stripDefaultedBuiltins(user: Record<string, UpstreamConfig>): Record<string, UpstreamConfig> {
  const out: Record<string, UpstreamConfig> = {};
  for (const [name, cfg] of Object.entries(user)) {
    if (isBuiltinUpstream(name)) {
      const delta = stripBuiltinDefaultFields(name, cfg);
      const overrides = Object.keys(delta).filter((key) => key !== 'type');
      if (overrides.length === 0) continue;
      out[name] = delta;
      continue;
    }
    out[name] = cfg;
  }
  return out;
}

export function loadConfig(
  filePath: string,
  runtime: RuntimeAdapters,
  legacyFailoverPath?: string,
  options?: { applyEnv?: boolean },
): Config {
  let raw: Record<string, unknown> = {};
  if (runtime.fs.exists(filePath)) {
    assertPrivateFile(filePath, runtime.system.platform);
    const secretsPath = secretsFileFor(filePath, runtime);
    if (runtime.fs.exists(secretsPath)) assertPrivateFile(secretsPath, runtime.system.platform);
    try {
      raw = JSON.parse(runtime.fs.readText(filePath)) as Record<string, unknown>;
    } catch (e) {
      throw new Error(`Invalid config: ${filePath} is not valid JSON (${(e as Error).message})`);
    }
  }
  // Old files keep working: migrations run in memory; `config migrate` writes
  // the upgraded file back with a backup.
  raw = migrateConfigRaw(raw).config;
  if (options?.applyEnv !== false) applyEnvOverrides(raw, runtime);

  // Migrate a legacy data/failover.json into config.json (in memory).
  if (!isRecord(raw.failover)) {
    const legacy = legacyFailoverPath ?? failoverFile(runtime);
    if (runtime.fs.statKind(legacy) === 'file') {
      try {
        const parsed = JSON.parse(runtime.fs.readText(legacy)) as Record<string, unknown>;
        raw.failover = {
          enabled: parsed.enabled !== false,
          max_retries: Number(parsed.max_retries) > 0 ? Math.floor(Number(parsed.max_retries)) : 3,
        };
      } catch {
        /* ignore an unreadable legacy file */
      }
    }
  }
  // Overlay the secrets file before validation, so schema rules that depend on
  // secret fields (client token presence) see the effective config.
  const withSecrets = applySecrets(raw, readSecrets(runtime, secretsFileFor(filePath, runtime)));

  const parsed = ConfigSchema.safeParse(withSecrets);
  if (!parsed.success) throw new Error(`Invalid config: ${parsed.error.message}`);
  // Built-in upstreams are always present in the effective config; user
  // entries override their compiled defaults field by field.
  parsed.data.upstreams = mergeBuiltinUpstreams(parsed.data.upstreams);
  // Belt and braces: even a config written with a newer schema_version cannot
  // load an upstream without an id (e.g. a hand-edited file or a test fixture).
  const used = new Set<string>();
  for (const [name, cfg] of Object.entries(parsed.data.upstreams)) {
    if (cfg.id && UPSTREAM_ID_RE.test(cfg.id)) {
      used.add(cfg.id);
      continue;
    }
    const base = upstreamIdFromName(name);
    let id = base || 'upstream';
    let suffix = 2;
    while (used.has(id)) id = `${base || 'upstream'}${suffix++}`;
    cfg.id = id;
    used.add(id);
  }
  return parsed.data;
}

export function saveConfig(filePath: string, cfg: Config, runtime: RuntimeAdapters): void {
  const dir = runtime.path.dirname(filePath);
  runtime.fs.mkdirp(dir);
  runtime.fs.writeText(filePath, `${JSON.stringify(cfg, null, 2)}\n`);
}
