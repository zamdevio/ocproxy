# Phase — Centralized state storage (SQLite)

**Status: PROPOSED.** Centralize the high-volume, query-heavy stores that today are
append-only JSONL scattered across `~/.local/share/ocproxy` and
`~/.local/state/ocproxy` into one SQLite database, while config, secrets, small state
files, logs, and inspector media stay as files. Cross-platform stays a hard constraint.

## Goal

Dashboard queries stop scanning raw bytes, growth gets a real retention cap, and the
on-disk layout stays boring: one database for recorded traffic state, plain files for
everything a human may want to read, diff, or tail.

## Grounded numbers (2026-12-29, this machine)

| Store | Size | Grows with | Reader cost today |
|---|---|---|---|
| `share/inspector-media/` | 16 MB | request/response bodies | per-file on open |
| `share/inspector.jsonl` | 9.1 MB | one line per request | full-file scan per query |
| `state/logs/` | 1.5 MB | service text | tail (fine) |
| `state/usage/*.jsonl` | 616 KB | one line per request | `readUsage()` re-reads + JSON-parses 7 days on **every** Overview load |
| `state/audit.jsonl` | 148 KB | one line per action | rotated, full scan |
| `config.json` + `secrets.json` | 28 KB | — | fine |

Two problems to solve: **query cost is O(all bytes)** (worst on the busiest dashboards),
and **nothing prunes** usage/inspector — they grow forever, request-proportional.

## Decision

**SQLite via `bun:sqlite`** — built into Bun (zero new dependencies, native on
Windows/macOS/Linux; the CLI already requires Bun ≥ 1.1). Single-writer service + WAL
mode is SQLite's happy path. One database file: `state/ocproxy.db`.

### Moves into the DB

- **`requests`** — usage rollup events (`ts`, `client`, `upstream`, `model`, `status`,
  `ms`, `bytes_in`, `bytes_out`), indexed on `ts` (+ `client`, `upstream` for the
  Overview's by-token/by-upstream views). `/api/usage` and `/metrics` become indexed
  range queries instead of re-parsing days of JSONL.
- **`audit`** — same event shape as `audit.jsonl`, indexed on `ts`; existing
  `AUDIT_RETENTION` rotation becomes a SQL delete.
- **`inspector_traces`** — the metadata rows from `inspector.jsonl` (id, ts, client,
  upstream, method, path, status, ms, media path, sizes), indexed on `ts`/`client`/
  `status` → Inspector filters and replay lookups become real queries.

### Stays as files, deliberately

- **`config.json` + `secrets.json`** — hand-editable, diffable, user-owned. Untouched.
- **`inspector-media/`** — request/response **bodies stay on disk**; 16 MB of blobs
  inside a DB would bloat it for zero query benefit. DB rows reference the media path;
  retention deletes file + row together.
- **`logs/`** — text, `tail -f`, external tooling. Untouched.
- **`sessions.json`, `nodes.json`, `tunnel-timing.json`, models cache, completions,
  fingerprint** — small; CLI-side readers exist outside the service. Out of scope for
  this phase; revisit only if atomicity becomes a real problem.

## Schema sketch (slice 0 starting point)

```sql
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA wal_autocheckpoint = 1000;

CREATE TABLE requests (
  ts INTEGER NOT NULL,            -- epoch ms
  client TEXT, upstream TEXT, model TEXT,
  status INTEGER NOT NULL, ms INTEGER, bytes_in INTEGER DEFAULT 0, bytes_out INTEGER DEFAULT 0
);
CREATE INDEX idx_requests_ts ON requests(ts);
CREATE INDEX idx_requests_client ON requests(client, ts);

CREATE TABLE audit (
  ts INTEGER NOT NULL, actor TEXT, action TEXT, subject TEXT, detail TEXT
);
CREATE INDEX idx_audit_ts ON audit(ts);

CREATE TABLE inspector_traces (
  id TEXT PRIMARY KEY, ts INTEGER NOT NULL,
  client TEXT, upstream TEXT, method TEXT, path TEXT,
  status INTEGER, ms INTEGER, media_path TEXT, bytes_in INTEGER, bytes_out INTEGER
);
CREATE INDEX idx_traces_ts ON inspector_traces(ts);

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);  -- schema version marker
```

A small core module (`packages/core/src/db.ts`) owns: open (with pragmas), migration
steps keyed by version, and typed query helpers. Callers never hand-write SQL outside
it.

## Migration

- Config `schema_version` bumps (5 → 6). On first boot with the new build: create the
  DB, run `CREATE TABLE IF NOT EXISTS`, then one-time import from the existing
  `usage/*.jsonl`, `audit.jsonl`, and `inspector.jsonl` rows, then rename the source
  files `*.migrated` (never deleted — the user's disk, their history).
- Import is idempotent and fast (transaction per file); a `.migrated` marker set in
  `meta` prevents re-import.
- **Downgrade note:** an older build after migration sees empty JSONL state. Acceptable;
  documented in the release notes and the backup export is the rollback path.
- **Backup** (`ocproxy backup` / `/api/backup/*`): gains a portable export — DB tables
  dumped to JSON (or bundled with the existing archive format) so backups stay diffable
  and restorable to both old and new builds.

## Retention (the actual size fix)

- New config block `storage: { retention_days: 30 }` (0 = keep forever), surfaced in
  Settings and `ocproxy config`.
- A service-side periodic sweep (on rollup flush cadence) deletes `requests`,
  `audit`, and `inspector_traces` rows past the window — and for
  `inspector_traces`, unlinks the referenced `inspector-media/` files.
- `PRAGMA wal_autocheckpoint` keeps the WAL small; no manual `VACUUM` in the hot path.

## Slices

- **Slice 0 — core db module:** `packages/core/src/db.ts` (open/migrations/helpers),
  schema above, unit tests with an in-memory DB.
- **Slice 1 — usage:** write path (proxy request recording) and read path (`readUsage`
  internals) to the DB; CLI `usage` command and `/api/usage` + `/metrics` read through
  it; JSONL import + `.migrated` rename; tests prove CLI and dashboard agree with the
  pre-migration numbers.
- **Slice 2 — audit:** writer + retention via SQL; `audit.jsonl` import.
- **Slice 3 — inspector:** trace metadata rows + media-path retention tie-in;
  `inspector.jsonl` import; Inspector/replay reads switch to SQL.
- **Slice 4 — retention + config:** `storage.retention_days`, sweep job, Settings page
  + `config` surface, docs.
- **Slice 5 — backup + cleanup:** backup export/import round-trip through the DB;
  remove the JSONL writers; README/docs mention.

Each slice ends with the full local CI gate green (lint, knip, `madge:circular`, expgov,
typecheck, test, build, smoke artifact) per the
[`README`](./README.md#gate-between-pieces-of-work) batch rules.

## Parallel safety

- **File ownership.** This phase owns `packages/core/src/{db,usage,audit,paths}.ts` and
  the proxy-side write hooks for usage/inspector. It must **not** run concurrently with
  `protocol-translation` slices touching `packages/proxy` — sequence it to start after
  that phase's current batch lands (it can start anytime; just coordinate the
  proxy-writer files).
- `apps/web` impact is small (Settings + Usage pages read the same shapes), so it can
  share batches with the `sweep.md` phase without file overlap.
- Same commit rules as the sweep phase: named commits (`storage: <slice> — …`), no
  `git add -A`, never commit another agent's in-flight files.

## Verification

- Before/after equivalence test: with a snapshot of real `usage/*.jsonl`, the DB-backed
  `readUsage` returns totals byte-equal (requests, errors, in/out, byClient, series) to
  the JSONL version — this is the slice 1 acceptance test.
- Retention test: N days seeded, sweep runs, only the window survives, media files
  unlinked with their rows.
- Backup round-trip: export → wipe → import → totals equal.
- Cross-platform smoke: the CI matrix (Windows/macOS/Linux runners) exercises the db
  module — `bun:sqlite` is bundled with Bun on all three, no native builds.
