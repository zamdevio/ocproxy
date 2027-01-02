import type { RuntimeAdapters } from './runtime/contracts';

/**
 * Secrets split: `config.json` stays exportable and redacted by construction.
 * Plaintext secrets (upstream credentials, sessions, legacy client/admin
 * tokens, identity authorization) live in a `0600` `secrets.json` beside the
 * config file. Loading overlays the secrets back in, so every reader sees the
 * effective config; writing splits them out again, so config never holds them.
 *
 * Overlay rule: the config file wins during migration (a pre-split config
 * keeps working), the secrets file fills everything the config leaves unset.
 */

export interface SecretsRecord {
  proxy_token?: string | null;
  ui?: { token?: string };
  identity?: { authorization?: string };
  clients?: Record<string, { token?: string }>;
  upstreams?: Record<string, { api_key?: string; session?: string; headers?: Record<string, string> }>;
}

const SECRET_UPSTREAM_FIELDS = ['api_key', 'session'] as const;
const SECRET_CLIENT_FIELDS = ['token'] as const;
const SECRET_HEADER_RE = /authorization|api-key|token|secret|cookie/i;

export function secretsFileFor(configPath: string, runtime: RuntimeAdapters): string {
  return runtime.path.join(runtime.path.dirname(configPath), 'secrets.json');
}

export function readSecrets(runtime: RuntimeAdapters, file: string): SecretsRecord {
  if (runtime.fs.statKind(file) !== 'file') return {};
  try {
    const parsed = JSON.parse(runtime.fs.readText(file)) as SecretsRecord;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

export function writeSecrets(runtime: RuntimeAdapters, file: string, record: SecretsRecord): void {
  const dir = runtime.path.dirname(file);
  runtime.fs.mkdirp(dir);
  const tmp = `${file}.${runtime.system.pid}.tmp`;
  runtime.fs.writeText(tmp, `${JSON.stringify(record, null, 2)}\n`);
  runtime.fs.chmod(tmp, 0o600);
  runtime.fs.rename(tmp, file);
  runtime.fs.chmod(file, 0o600);
}

/**
 * Pull the secret fields out of a config-shaped object. The returned config is
 * a deep copy, safe to persist; the returned record holds exactly the secrets
 * present in the input (nothing stale survives a write).
 */
export function splitSecrets<T extends Record<string, unknown>>(cfg: T): { config: T; secrets: SecretsRecord } {
  const config = JSON.parse(JSON.stringify(cfg)) as T;
  const out = config as Record<string, unknown>;
  const secrets: SecretsRecord = {};

  if (out.proxy_token !== undefined && out.proxy_token !== null) {
    secrets.proxy_token = out.proxy_token as string;
    out.proxy_token = null;
  }
  const ui = out.ui as Record<string, unknown> | undefined;
  if (ui && ui.token !== undefined && ui.token !== null) {
    secrets.ui = { token: ui.token as string };
    ui.token = undefined;
  }
  const identity = out.identity as Record<string, unknown> | undefined;
  if (identity && identity.authorization !== undefined && identity.authorization !== null) {
    secrets.identity = { authorization: identity.authorization as string };
    identity.authorization = undefined;
  }
  const clients = out.clients as Record<string, Record<string, unknown>> | undefined;
  if (clients) {
    for (const [name, client] of Object.entries(clients)) {
      if (!client || typeof client !== 'object') continue;
      for (const field of SECRET_CLIENT_FIELDS) {
        if (client[field] !== undefined && client[field] !== null) {
          secrets.clients ??= {};
          secrets.clients[name] ??= {};
          secrets.clients[name][field] = client[field] as string;
          client[field] = undefined;
        }
      }
    }
  }
  const upstreams = out.upstreams as Record<string, Record<string, unknown>> | undefined;
  if (upstreams) {
    for (const [name, upstream] of Object.entries(upstreams)) {
      if (!upstream || typeof upstream !== 'object') continue;
      for (const field of SECRET_UPSTREAM_FIELDS) {
        if (upstream[field] !== undefined && upstream[field] !== null) {
          secrets.upstreams ??= {};
          secrets.upstreams[name] ??= {};
          secrets.upstreams[name][field] = upstream[field] as string;
          upstream[field] = undefined;
        }
      }
      const headers = upstream.headers as Record<string, string> | undefined;
      if (headers && typeof headers === 'object' && !Array.isArray(headers)) {
        for (const [header, value] of Object.entries(headers)) {
          if (!SECRET_HEADER_RE.test(header)) continue;
          secrets.upstreams ??= {};
          secrets.upstreams[name] ??= {};
          secrets.upstreams[name].headers ??= {};
          secrets.upstreams[name].headers[header] = String(value);
          delete headers[header];
        }
        if (Object.keys(headers).length === 0) upstream.headers = undefined;
      }
    }
  }
  return { config: out as T, secrets };
}

/** Overlay secrets onto a config without clobbering values the config carries. */
export function applySecrets<T extends Record<string, unknown>>(cfg: T, secrets: SecretsRecord): T {
  const merged = JSON.parse(JSON.stringify(cfg)) as Record<string, unknown>;

  if ((merged.proxy_token === undefined || merged.proxy_token === null) && secrets.proxy_token) {
    merged.proxy_token = secrets.proxy_token;
  }
  const uiSecret = secrets.ui?.token;
  if (uiSecret) {
    const ui = (merged.ui ?? {}) as Record<string, unknown>;
    if (ui.token === undefined || ui.token === null) ui.token = uiSecret;
    merged.ui = ui;
  }
  const authSecret = secrets.identity?.authorization;
  if (authSecret) {
    const identity = (merged.identity ?? {}) as Record<string, unknown>;
    if (identity.authorization === undefined || identity.authorization === null) identity.authorization = authSecret;
    merged.identity = identity;
  }
  if (secrets.clients) {
    const clients = (merged.clients ?? {}) as Record<string, Record<string, unknown>>;
    for (const [name, fields] of Object.entries(secrets.clients)) {
      const client = (clients[name] ?? {}) as Record<string, unknown>;
      for (const field of SECRET_CLIENT_FIELDS) {
        const secret = fields[field];
        if (secret && (client[field] === undefined || client[field] === null)) client[field] = secret;
      }
      clients[name] = client;
    }
    merged.clients = clients;
  }
  if (secrets.upstreams) {
    const upstreams = (merged.upstreams ?? {}) as Record<string, Record<string, unknown>>;
    for (const [name, fields] of Object.entries(secrets.upstreams)) {
      const upstream = (upstreams[name] ?? {}) as Record<string, unknown>;
      for (const field of SECRET_UPSTREAM_FIELDS) {
        const secret = fields[field];
        if (secret && (upstream[field] === undefined || upstream[field] === null)) upstream[field] = secret;
      }
      if (fields.headers) {
        const headers =
          upstream.headers && typeof upstream.headers === 'object' && !Array.isArray(upstream.headers)
            ? { ...(upstream.headers as Record<string, string>) }
            : {};
        for (const [header, value] of Object.entries(fields.headers)) {
          if (headers[header] === undefined) headers[header] = value;
        }
        upstream.headers = headers;
      }
      upstreams[name] = upstream;
    }
    merged.upstreams = upstreams;
  }
  return merged as T;
}
