# Config lifecycle (P4, 2026-12-10)

- `CONFIG_SCHEMA_VERSION = 2` with a migration list in
  `packages/core/src/migrations.ts`; `loadConfig` applies migrations in memory
  (old files keep working) and refuses a config from a newer CLI with a clear
  message. v1→v2 moves the legacy free-lane endpoint to `/zen/v1`.
- `config migrate [--dry-run]`: backs the file up as
  `config.json.bak.<timestamp>`, writes the upgraded file through the store
  (atomic, secrets split), prints each applied migration; idempotent.
- Hot reload with a last-good fallback: one shared `ConfigLoader` per server
  (routing, dashboard, data plane) re-reads on change and keeps serving the
  last valid config when an edit is broken; `/api/config` returns it with
  `_reload_error` so the dashboard stays usable. Verified live: a corrupted
  config keeps the data plane streaming, restore applies without restart.
