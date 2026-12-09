/**
 * Config schema migrations. Each migration upgrades one version; `loadConfig`
 * applies them in memory so old files keep working, and `config migrate`
 * writes the result back (with a backup).
 */

export const CONFIG_SCHEMA_VERSION = 2;

export interface ConfigMigration {
  from: number;
  to: number;
  summary: string;
  migrate(raw: Record<string, unknown>): Record<string, unknown>;
}

const LEGACY_FREE_BASE = 'https://opencode.ai/inference/openai/v1';
const ZEN_BASE = 'https://opencode.ai/zen/v1';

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
