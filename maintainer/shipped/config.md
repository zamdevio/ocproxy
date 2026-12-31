# Config — paths, store, lifecycle, schema guard

Merged from `paths-config-services.md`, `config-lifecycle.md`, and
`schema-guard.md`.

## Paths, config store, services (P4-era, 2026-12-10)

- Cross-platform path set: config/data/state/cache/logs/runtime for Linux XDG,
  macOS Library dirs, and Windows AppData, with `OCPROXY_HOME` and per-dir env
  overrides. Tests cover all three platforms.
- `createConfigStore`: zod-validated, atomic `tmp` + rename, `0600`, pid lock
  with stale-lock recovery. CLI `config path|paths|list|get|set|unset|validate|export`.
- Background services: `start` detaches by default and is idempotent, `-fg`
  attaches, `status`, `stop`, `restart`, `logs [--follow]`.
- `policy client|upstream|rule` edits config through the store; rules are
  enforced in the proxy (deny, rpm, max output tokens).
- `doctor` reports platform, paths, config, services, ports, and optional
  binaries. `doctor check` creates missing directories on first run.
- Cross-platform CI matrix (Ubuntu, macOS, Windows) plus multi-target release
  binaries.

## Schema migrations and hot reload (2026-12-10)

- `CONFIG_SCHEMA_VERSION` with a migration list in
  `packages/core/src/migrations.ts`; `loadConfig` applies migrations in memory
  (old files keep working) and refuses a config from a newer CLI with a clear
  message.
- `config migrate [--dry-run]`: backs the file up as
  `config.json.bak.<timestamp>`, writes the upgraded file through the store
  (atomic, secrets split), prints each applied migration; idempotent.
- Hot reload with a last-good fallback: one shared `ConfigLoader` per server
  re-reads on change and keeps serving the last valid config when an edit is
  broken; `/api/config` returns it with `_reload_error` so the dashboard stays
  usable. Verified live: a corrupted config keeps the data plane streaming,
  restore applies without restart.

## Schema version guard (2026-12-30)

`schema_version` is read-only on the Config page. `ocproxy config set`,
`ocproxy config import`, and `POST /api/config/key` refuse to change or unset
it while the file loads. A hand-edited newer number makes the file unloadable,
so the same command can restore this CLI's version, and the Config page offers
Restore supported schema.

**Verified** on a copy under `/tmp/ocproxy` (separate runtime dir, port 17443):
setting `schema_version` to 8 was refused and the copy stayed at 6. After the
copy was hand-edited to 8, other writes failed, the Config page showed the
reload error and the restore button, and restore wrote 6 and cleared the error.
Production `127.0.0.1:7410` stayed on schema 6 and `/health` returned `{ ok: true }`.
