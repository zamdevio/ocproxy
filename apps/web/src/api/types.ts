/** Shared dashboard API response and patch types. */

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

/** `/api/tokens`: one API token as `ocproxy token get` sees it. */
export interface TokenView {
  name: string;
  prefix: string | null;
  /** Epoch ms of the last proxied request with this token; null = never used. */
  last_used: number | null;
  scopes: string[];
  formats: string[];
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
  rpm?: number | null;
  allowed_models?: string[];
  denied_models?: string[];
  max_body_bytes?: number | null;
  tools_mode?: string | null;
}

export const UPSTREAM_FORMATS = ['openai', 'anthropic', 'gemini'] as const;
export type UpstreamFormat = (typeof UPSTREAM_FORMATS)[number];
export type FormatProbeState = 'untested' | 'passed' | 'failed';

/** Declared upstream wire format, its real probe verdict, and an optional per-format endpoint. */
export interface FormatEntry {
  type: UpstreamFormat;
  probe: FormatProbeState;
  /** Serve this format from a different endpoint than the provider base URL. */
  base_url?: string | null;
}

export interface ProbeOutcome {
  upstream: string;
  format: UpstreamFormat;
  probe: 'passed' | 'failed';
  status: number | null;
  error?: string;
  model: string;
}

/** `/api/upstreams/:name`: one upstream as `ocproxy upstream get` sees it. Credentials never come back. */
export interface PresetSummary {
  id: string;
  display: string;
  formats: Array<'openai' | 'anthropic' | 'gemini'>;
  auth: 'bearer' | 'x-api-key' | 'x-goog-api-key';
  base_url: string;
  upstream_type: string;
  session_mode: 'auto' | 'static' | 'off';
  summary: string;
  docs_url?: string;
  /** Provider name the brand-icon lookup keys on (defaults to `id`). */
  icon_name?: string;
}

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
  session_mode: 'auto' | 'static' | 'off';
  has_api_key: boolean;
  has_session: boolean;
  /** Secret-looking values read `***`; sending `***` back keeps the stored value. */
  headers: Record<string, string>;
  rpm: number | null;
  concurrency: number | null;
  formats: FormatEntry[];
  catalog_url: string | null;
  default_model: string | null;
}

export interface UpstreamCreate {
  name: string;
  type: string;
  base_url?: string;
  api_key?: string;
  headers?: Record<string, string>;
  formats?: FormatEntry[];
  session_mode?: 'auto' | 'static' | 'off';
  default_model?: string | null;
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
  session_mode?: 'auto' | 'static' | 'off';
  context_window?: number | null;
  rpm?: number | null;
  concurrency?: number | null;
  headers?: Record<string, string> | null;
  formats?: FormatEntry[] | null;
  enabled?: boolean;
  catalog_url?: string | null;
  default_model?: string | null;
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
