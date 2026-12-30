# Storage — slice 3: state database module (2026-12-30)

`packages/core/src/db.ts` opens `state/ocproxy.db` with WAL and creates the
`requests`, `audit`, and `inspector_traces` tables. The database version lives in
`PRAGMA user_version`. Config `schema_version` stays 6. Usage, audit, and inspector
still write JSONL; later slices move those writers over.

**Verified** with in-memory tests: a fresh database gets the three tables, migrate
keeps existing rows, and a newer `user_version` is refused.
