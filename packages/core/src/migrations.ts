/**
 * Config schema migrations. Each migration upgrades one version; `loadConfig`
 * applies them in memory so old files keep working, and `config migrate`
 * writes the result back (with a backup).
 */

export const CONFIG_SCHEMA_VERSION = 9;

export interface ConfigMigration {
  from: number;
  to: number;
  summary: string;
  migrate(raw: Record<string, unknown>): Record<string, unknown>;
}

const LEGACY_FREE_BASE = 'https://opencode.ai/inference/openai/v1';
const ZEN_BASE = 'https://opencode.ai/zen/v1';

/** Lowercase letters and digits only, derived from an upstream name. */
export function upstreamIdFromName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export const CONFIG_MIGRATIONS: ConfigMigration[] = [
  {
    from: 1,
    to: 2,
    summary: `free-lane endpoint: ${LEGACY_FREE_BASE} → ${ZEN_BASE}`,
    migrate(raw) {
      const out = structuredClone(raw);
      if (out.upstream_base === LEGACY_FREE_BASE) out.upstream_base = ZEN_BASE;
      const upstreams = out.upstreams;
      if (isRecord(upstreams)) {
        const free = upstreams['opencode-free'];
        if (isRecord(free) && free.base_url === LEGACY_FREE_BASE) free.base_url = ZEN_BASE;
      }
      return out;
    },
  },
  {
    from: 2,
    to: 3,
    summary: 'derived upstream ids (lowercase alphanumeric, unique)',
    migrate(raw) {
      const out = structuredClone(raw);
      const upstreams = out.upstreams;
      if (!isRecord(upstreams)) return out;
      const used = new Set<string>();
      for (const [name, cfg] of Object.entries(upstreams)) {
        if (!isRecord(cfg)) continue;
        if (typeof cfg.id === 'string' && /^[a-z0-9]+$/.test(cfg.id)) {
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
      return out;
    },
  },
  {
    from: 3,
    to: 4,
    summary: 'failover moved from data/failover.json into config.json',
    migrate(raw) {
      // In-memory config migration cannot read data/failover.json (no runtime
      // adapters here); loadConfig overlays it when present.
      return raw;
    },
  },
  {
    from: 4,
    to: 5,
    summary: 'remove dead config keys (no runtime reader)',
    migrate(raw) {
      const out = structuredClone(raw);
      for (const key of ['upstream_base', 'allowed_models']) Reflect.deleteProperty(out, key);
      if (isRecord(out.defaults)) {
        Reflect.deleteProperty(out.defaults, 'protocol');
        Reflect.deleteProperty(out.defaults, 'log_level');
      }
      if (isRecord(out.expose)) Reflect.deleteProperty(out.expose, 'mode');
      if (isRecord(out.nodes)) {
        for (const key of ['enabled', 'sticky_ttl_ms', 'cooldown_ms', 'soft_cap_default', 'retries']) {
          Reflect.deleteProperty(out.nodes, key);
        }
      }
      return out;
    },
  },
  {
    from: 5,
    to: 6,
    summary: 'drop unused nodes, expose, ui.port, and proxy_token keys',
    migrate(raw) {
      const out = structuredClone(raw);
      Reflect.deleteProperty(out, 'nodes');
      Reflect.deleteProperty(out, 'expose');
      Reflect.deleteProperty(out, 'proxy_token');
      if (isRecord(out.ui)) Reflect.deleteProperty(out.ui, 'port');
      return out;
    },
  },
  {
    from: 6,
    to: 7,
    summary: "upstream type 'openai-compatible' renamed to 'openai' (base URLs preserved)",
    migrate(raw) {
      const out = structuredClone(raw);
      const upstreams = out.upstreams;
      if (isRecord(upstreams)) {
        for (const cfg of Object.values(upstreams)) {
          if (isRecord(cfg) && cfg.type === 'openai-compatible') cfg.type = 'openai';
        }
      }
      return out;
    },
  },
  {
    from: 7,
    to: 8,
    summary: 'drop the unused per-token protocol field (routing is by URL path)',
    migrate(raw) {
      const out = structuredClone(raw);
      const clients = out.clients;
      if (isRecord(clients)) {
        for (const client of Object.values(clients)) {
          if (isRecord(client)) Reflect.deleteProperty(client, 'protocol');
        }
      }
      return out;
    },
  },
  {
    from: 8,
    to: 9,
    summary: 'replace requires_session with session_mode (auto|static|off)',
    migrate(raw) {
      const out = structuredClone(raw);
      const upstreams = out.upstreams;
      if (isRecord(upstreams)) {
        for (const cfg of Object.values(upstreams)) {
          if (!isRecord(cfg)) continue;
          if (cfg.requires_session === true && cfg.session_mode === undefined) {
            cfg.session_mode = cfg.type === 'opencode-go' || cfg.type === 'opencode-console' ? 'auto' : 'static';
          }
          Reflect.deleteProperty(cfg, 'requires_session');
        }
      }
      return out;
    },
  },
];

export interface MigrationResult {
  config: Record<string, unknown>;
  from: number;
  applied: ConfigMigration[];
}

/** Upgrade a raw config object to the current schema version (in memory). */
export function migrateConfigRaw(raw: Record<string, unknown>): MigrationResult {
  const declared = raw.schema_version;
  const from = typeof declared === 'number' ? declared : 1;
  if (from > CONFIG_SCHEMA_VERSION) {
    throw new Error(
      `config schema_version ${from} is newer than this CLI supports (${CONFIG_SCHEMA_VERSION}); upgrade ocproxy`,
    );
  }
  let config = raw;
  let version = from;
  const applied: ConfigMigration[] = [];
  for (;;) {
    const migration = CONFIG_MIGRATIONS.find((candidate) => candidate.from === version);
    if (!migration) break;
    config = migration.migrate(config);
    version = migration.to;
    applied.push(migration);
  }
  config.schema_version = CONFIG_SCHEMA_VERSION;
  return { config, from, applied };
}
