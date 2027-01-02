import {
  CONFIG_SCHEMA_VERSION,
  type Config,
  createConfigStore,
  loadConfig,
  normalizeCorsOrigin,
  readConfigPath,
  redactConfig,
} from '@ocproxy/core';
import { ControlError } from '.';
import { DEFAULT_TTL_MS } from '../auth/sessions';
import type { CliContext } from '../types';

/**
 * Settings, CORS, and raw config key access shared by the CLI and the
 * dashboard API. Every write goes through `ConfigStore` (0600 + atomic), and
 * every `ControlError` maps to a 400 in the API or a CLI failure.
 */

export interface SettingsView {
  port: number;
  host: string;
  metrics: boolean;
  session_ttl_ms: number | null;
  session_ttl_default_ms: number;
  session_ttl_remote_ms: number | null;
  session_max_age_ms: number | null;
  session_max: number | null;
  revoke_on_unexpose: boolean;
  expose: boolean;
  expose_tailscale: boolean;
  expose_cloudflared: boolean;
  access?: Record<string, Record<string, boolean | undefined>>;
  onboarded?: boolean;
  cors_origins: string[];
  tools_mode: Config['tools_mode'];
  catalog_url: string | null;
  timezone: string | null;
}

export interface SettingsPatch {
  port?: number;
  host?: string;
  metrics?: boolean;
  session_ttl_ms?: number | null;
  session_ttl_remote_ms?: number | null;
  session_max_age_ms?: number | null;
  session_max?: number | null;
  revoke_on_unexpose?: boolean;
  expose?: boolean;
  expose_tailscale?: boolean;
  expose_cloudflared?: boolean;
  access?: Record<string, Record<string, boolean | undefined>>;
  onboarded?: boolean;
  cors_origins?: string[];
  tools_mode?: Config['tools_mode'];
  catalog_url?: string | null;
  timezone?: string | null;
}

export function getSettings(ctx: CliContext): SettingsView {
  const cfg = loadConfig(ctx.configFile, ctx.runtime);
  return {
    port: cfg.port,
    host: cfg.host,
    metrics: cfg.ui?.metrics === true,
    session_ttl_ms: cfg.ui?.session_ttl_ms ?? null,
    session_ttl_default_ms: DEFAULT_TTL_MS,
    session_ttl_remote_ms: cfg.ui?.session_ttl_remote_ms ?? null,
    session_max_age_ms: cfg.ui?.session_max_age_ms ?? null,
    session_max: cfg.ui?.session_max ?? null,
    revoke_on_unexpose: cfg.ui?.revoke_on_unexpose === true,
    expose: cfg.ui?.expose !== false,
    expose_tailscale: cfg.ui?.expose_tailscale !== false,
    expose_cloudflared: cfg.ui?.expose_cloudflared !== false,
    onboarded: cfg.ui?.onboarded !== false,
    access: cfg.ui?.access ?? {},
    cors_origins: cfg.cors_origins ?? [],
    tools_mode: cfg.tools_mode ?? 'merge',
    catalog_url: cfg.catalog_url ?? null,
    timezone: cfg.ui?.timezone ?? null,
  };
}

function validTimeZone(zone: string): boolean {
  try {
    Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function positiveMs(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 60_000) {
    throw new ControlError(`${label} must be at least 60000 (one minute), or null for the default`);
  }
}

function optionalMs(value: unknown, label: string): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'number') throw new ControlError(`${label} must be a number of milliseconds, or null`);
  positiveMs(label, value);
  return value;
}

function parseOrigins(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new ControlError('cors_origins must be an array of origins');
  try {
    return [...new Set(value.map((item) => normalizeCorsOrigin(String(item))))];
  } catch (e) {
    throw new ControlError(String((e as Error).message));
  }
}

export function updateSettings(ctx: CliContext, body: SettingsPatch): SettingsView {
  if (body.port !== undefined && (!Number.isInteger(body.port) || body.port < 1 || body.port > 65535)) {
    throw new ControlError('port must be an integer between 1 and 65535');
  }
  if (body.host !== undefined && typeof body.host !== 'string') throw new ControlError('host must be a string');
  if (body.tools_mode !== undefined && !['merge', 'template', 'client'].includes(body.tools_mode)) {
    throw new ControlError('tools_mode must be merge, template, or client');
  }
  if (body.timezone !== undefined && body.timezone !== null && body.timezone !== '') {
    if (typeof body.timezone !== 'string' || !validTimeZone(body.timezone)) {
      throw new ControlError('timezone must be an IANA zone such as UTC, or null for local time');
    }
  }
  if (body.catalog_url !== undefined && body.catalog_url !== null) {
    throw new ControlError('catalog_url is per provider: ocproxy provider set NAME --catalog-url URL');
  }
  const ttl = optionalMs(body.session_ttl_ms, 'session_ttl_ms');
  const remoteTtl = optionalMs(body.session_ttl_remote_ms, 'session_ttl_remote_ms');
  const maxAge = optionalMs(body.session_max_age_ms, 'session_max_age_ms');
  if (body.session_max !== undefined && body.session_max !== null) {
    if (!Number.isInteger(body.session_max) || body.session_max < 1 || body.session_max > 50) {
      throw new ControlError('session_max must be an integer from 1 to 50');
    }
  }
  const origins = parseOrigins(body.cors_origins);

  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const surfaceEnabled = body.expose_tailscale === true || body.expose_cloudflared === true;
  store.update((draft) => {
    if (typeof body.port === 'number') draft.port = body.port;
    if (typeof body.host === 'string') draft.host = body.host;
    if (typeof body.metrics === 'boolean') draft.ui = { ...(draft.ui ?? {}), metrics: body.metrics };
    if (typeof body.expose === 'boolean') {
      draft.ui = { ...(draft.ui ?? {}), expose: body.expose };
    }
    if (typeof body.expose_tailscale === 'boolean') {
      draft.ui = { ...(draft.ui ?? {}), expose_tailscale: body.expose_tailscale };
    }
    if (typeof body.expose_cloudflared === 'boolean') {
      draft.ui = { ...(draft.ui ?? {}), expose_cloudflared: body.expose_cloudflared };
    }
    // `ui.expose` is the master gate for every remote surface: turning a
    // surface on must also open the master unless the same patch explicitly
    // turns the master off.
    if (surfaceEnabled && body.expose !== false) {
      draft.ui = { ...(draft.ui ?? {}), expose: true };
    }
    if (typeof body.onboarded === 'boolean') {
      draft.ui = { ...(draft.ui ?? {}), onboarded: body.onboarded };
    }
    if (body.access !== undefined) {
      draft.ui = { ...(draft.ui ?? {}), access: body.access as any };
    }
    if (typeof body.revoke_on_unexpose === 'boolean') {
      draft.ui = { ...(draft.ui ?? {}), revoke_on_unexpose: body.revoke_on_unexpose };
    }
    for (const [field, value] of [
      ['session_ttl_ms', ttl],
      ['session_ttl_remote_ms', remoteTtl],
      ['session_max_age_ms', maxAge],
      ['session_max', body.session_max],
    ] as const) {
      if (value === undefined) continue;
      draft.ui = { ...(draft.ui ?? {}) };
      if (value === null) Reflect.deleteProperty(draft.ui, field);
      else (draft.ui as Record<string, unknown>)[field] = value;
    }
    if (origins !== undefined) draft.cors_origins = origins;
    if (body.tools_mode !== undefined) draft.tools_mode = body.tools_mode;
    if (body.catalog_url === null) draft.catalog_url = undefined;
    if (body.timezone !== undefined) {
      draft.ui = { ...(draft.ui ?? {}) };
      if (body.timezone === null || body.timezone === '') Reflect.deleteProperty(draft.ui, 'timezone');
      else draft.ui.timezone = body.timezone;
    }
  });
  return getSettings(ctx);
}

export interface CorsView {
  origins: string[];
  policy: 'any' | 'allow-list';
}

function corsView(origins: string[]): CorsView {
  return { origins, policy: origins.length === 0 ? 'any' : 'allow-list' };
}

export function getCors(ctx: CliContext): CorsView {
  return corsView(loadConfig(ctx.configFile, ctx.runtime).cors_origins ?? []);
}

export function updateCors(ctx: CliContext, body: { action?: string; origin?: string; origins?: string[] }): CorsView {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  try {
    if (body.action === 'reset') {
      store.update((draft) => {
        draft.cors_origins = [];
      });
    } else if (body.action === 'remove') {
      const origin = normalizeCorsOrigin(body.origin ?? '');
      store.update((draft) => {
        draft.cors_origins = (draft.cors_origins ?? []).filter((item) => item !== origin);
      });
    } else if (body.action === 'set' && Array.isArray(body.origins)) {
      const origins = [...new Set(body.origins.map((item) => normalizeCorsOrigin(item)))];
      store.update((draft) => {
        draft.cors_origins = origins;
      });
    } else {
      const origin = normalizeCorsOrigin(body.origin ?? '');
      store.update((draft) => {
        const origins = draft.cors_origins ?? [];
        if (!origins.includes(origin)) origins.push(origin);
        draft.cors_origins = origins;
      });
    }
  } catch (e) {
    throw new ControlError(String((e as Error).message));
  }
  return corsView(store.read().cors_origins ?? []);
}

export interface ConfigKeyView {
  key: string;
  value: unknown;
}

function containsRedacted(value: unknown): boolean {
  if (value === '***') return true;
  if (Array.isArray(value)) return value.some(containsRedacted);
  if (value && typeof value === 'object') return Object.values(value).some(containsRedacted);
  return false;
}

export function getConfigKey(ctx: CliContext, key: string, opts?: { redact?: boolean }): ConfigKeyView {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const cfg = store.read();
  const raw = readConfigPath(cfg, key);
  if (raw === undefined) throw new ControlError(`no such key: ${key}`);
  if (!opts?.redact) return { key, value: raw };
  return { key, value: readConfigPath(redactConfig(cfg), key) };
}

const SECRET_KEY = /(?:^|\.)(?:token|token_hash|api_key|session|proxy_token|authorization|password)(?:\.|$)/i;

const SCHEMA_MANAGED = 'schema_version is managed by ocproxy config migrate';

function readRawConfig(ctx: CliContext): Record<string, unknown> {
  if (!ctx.runtime.fs.exists(ctx.configFile)) return {};
  try {
    const parsed = JSON.parse(ctx.runtime.fs.readText(ctx.configFile)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ControlError('config.json is not an object');
    }
    return parsed as Record<string, unknown>;
  } catch (e) {
    if (e instanceof ControlError) throw e;
    throw new ControlError(`config.json is not valid JSON (${String((e as Error).message)})`);
  }
}

/** schema_version is not a normal key. A hand-edited future version can be restored to this CLI's version. */
function setSchemaVersion(ctx: CliContext, value: unknown): ConfigKeyView {
  if (value !== CONFIG_SCHEMA_VERSION) throw new ControlError(SCHEMA_MANAGED);
  try {
    loadConfig(ctx.configFile, ctx.runtime);
    throw new ControlError(SCHEMA_MANAGED);
  } catch (e) {
    if (e instanceof ControlError) throw e;
    if (!/newer than this CLI/.test(String((e as Error).message))) {
      throw new ControlError(String((e as Error).message));
    }
  }
  const raw = readRawConfig(ctx);
  raw.schema_version = CONFIG_SCHEMA_VERSION;
  ctx.runtime.fs.writeText(ctx.configFile, `${JSON.stringify(raw, null, 2)}\n`);
  ctx.runtime.fs.chmod(ctx.configFile, 0o600);
  try {
    loadConfig(ctx.configFile, ctx.runtime);
  } catch (e) {
    throw new ControlError(String((e as Error).message));
  }
  return { key: 'schema_version', value: CONFIG_SCHEMA_VERSION };
}

export function setConfigKey(ctx: CliContext, key: string, value: unknown): ConfigKeyView {
  if (key === 'schema_version') return setSchemaVersion(ctx, value);
  if (containsRedacted(value) || (SECRET_KEY.test(key) && (value === '' || value === null))) {
    throw new ControlError('refusing to write a blank or redacted secret');
  }
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  try {
    // The raw recovery/CLI command for a surface must actually unblock it:
    // setting `ui.expose_tailscale` or `ui.expose_cloudflared` true also
    // opens the hidden master gate `ui.expose`.
    if ((key === 'ui.expose_tailscale' || key === 'ui.expose_cloudflared') && value === true) {
      store.update((draft) => {
        draft.ui = { ...(draft.ui ?? {}), expose: true, [key.slice(3)]: true } as Config['ui'];
      });
      return { key, value: store.get(key) };
    }
    store.set(key, value);
  } catch (e) {
    throw new ControlError(String((e as Error).message));
  }
  return { key, value: store.get(key) };
}

export function unsetConfigKey(ctx: CliContext, key: string): { key: string; present: boolean } {
  if (key === 'schema_version') throw new ControlError(SCHEMA_MANAGED);
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const present = store.get(key) !== undefined;
  try {
    store.unset(key);
  } catch (e) {
    throw new ControlError(String((e as Error).message));
  }
  return { key, present };
}
