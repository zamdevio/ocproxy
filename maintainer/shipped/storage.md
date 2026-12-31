# Storage — disk hygiene, capture defaults, retention, SQLite

**Landed 2026-12-30 → 2026-12-31.** Seven slices shipped one at a time; their
receipts are folded into this one file.

## Slice 0 — disk hygiene (2026-12-30)

Inspector capture creates a media folder only when a file is written. Orphan
media folders whose trace id is gone can be swept. Settings, `ocproxy storage
status`, and `GET /api/storage` report byte counts for config, usage, inspector,
media, logs, audit, and total. `ocproxy storage sweep` and `POST /api/storage/sweep`
are local-only.

**Verified live** with the rebuilt CLI on an isolated `OCPROXY_HOME` (port 17440):
a chat with no attachment left no media folder. Status bytes matched `du -sb`
for each store (total 2764). A seeded orphan folder was removed by
`ocproxy storage sweep`. The signed-in Settings page showed the same byte counts
and Sweep orphans removed a second seeded folder. Production `127.0.0.1:7410`
stayed up and `/health` returned `{ ok: true }`.

## Slice 1 — inspector capture defaults (2026-12-30)

New homes leave `storage.inspector.enabled` unset, and unset means off. Usage,
service logs, and audit still record. Turning capture on is local-only:
Settings **Record inspector traces**, or
`ocproxy config set storage.inspector.enabled true`. The Inspector page stays
available and says how to enable capture. Existing traces stay until cleared.

**Verified live** with the rebuilt CLI on an isolated `OCPROXY_HOME` (port 17441):
a chat with the key unset wrote a usage line and service logs, and wrote no
inspector trace. After enabling the key, the next chat recorded one trace.
The signed-in Settings switch turned capture off; a further chat left the
trace count unchanged, and Inspector showed the enable instructions. Production
`127.0.0.1:7410` stayed up and `/health` returned `{ ok: true }`.

## Slice 2 — retention presets and clear (2026-12-30)

Each store has a retention preset: `never`, `7d`, `14d`, `30d`, `90d`, or `6mo`.
Defaults are usage `30d`, logs `14d`, audit `30d`, and inspector `7d`. `never`
skips the age prune. Inspector traces still stop at 200. The service applies the
windows at start, and writes prune the store they touch. Settings and
`ocproxy storage clear` can drop records older than a window, or empty a store.
Clear and retention writes are local-only.

**Verified** on a copy of this machine's config, share, and state under
`/tmp/ocproxy`, port 17444: `never` kept a 2020 usage day across service start,
`storage clear usage --older-than 30d` removed that day, and the signed-in
Settings page saved usage retention to `never` and cleared a reseeded old day.
Production `127.0.0.1:7410` stayed on schema 6 and `/health` returned `{ ok: true }`.

## Slice 3 — state database module (2026-12-30)

`packages/core/src/db.ts` opens `state/ocproxy.db` with WAL and creates the
`requests`, `audit`, and `inspector_traces` tables. The database version lives in
`PRAGMA user_version`. Config `schema_version` stays 6. Usage, audit, and inspector
still write JSONL; later slices move those writers over.

**Verified** with in-memory tests: a fresh database gets the three tables, migrate
keeps existing rows, and a newer `user_version` is refused.

## Slice 4 — usage on SQLite (2026-12-30)

Usage reads come from `state/ocproxy.db`. The first read or write imports the
retained `state/usage/*.jsonl` day files once, then `recordUsage` writes both a
SQLite row and the JSONL line. CLI `usage`, `GET /api/usage`, and `/metrics` use
that reader. Retention and `storage clear` delete the matching rows as well as
the day files. Config `schema_version` stays 6. The database version is 2.
JSONL writers stay until slice 6. Backup still copies the JSONL day files.

**Verified:** on a copy of this machine's usage under `/tmp/ocproxy`, the 7-day
SQLite totals matched the JSONL reader (4146 requests, 305 errors, 62 gate
rejections). `ocproxy usage --json` returned the same request count. A signed-in
`createUnifiedHandler` check on a temp home imported two JSONL events and
returned those totals from `/api/usage` and `/metrics`. `127.0.0.1:7410` served
the rebuilt CLI against the copy, `/health` returned `{ ok: true }`, and the
Usage page showed 4,146 requests and 305 errors.

## Slice 5 — audit and inspector on SQLite (2026-12-30)

Audit reads come from `state/ocproxy.db`. Inspector list, replay, media lookup,
and the live event snapshot read `inspector_traces`. The first read imports the
current JSONL files, and later JSONL lines are upserted so a trace written only
to the file still shows up. `appendAudit` and `recordTrace` still write JSONL.
Retention and clear delete the matching rows. Dropping an inspector row also
removes that trace's media folder. Bodies and media stay files. Config
`schema_version` stays 6.

**Verified:** on a copy under `/tmp/ocproxy`, audit JSONL and SQLite both held
1271 rows, and inspector JSONL and SQLite both held 200 traces. Temp-home tests
imported audit and inspector JSONL, and pruning an old trace removed its row
and media folder. The rebuilt CLI served that copy on `127.0.0.1:7410`, and the
Inspector page listed the imported traces.

## Slice 6 — backup and JSONL cleanup (2026-12-31)

`recordUsage`, `appendAudit`, and `recordTrace` write only `state/ocproxy.db`.
Existing JSONL is still imported once, then ignored so a deleted row does not
come back from a leftover file. Backup checkpoints the WAL and includes
`state/ocproxy.db` in the state bundle. Restoring that file drops the old WAL
sidecars. An older backup that has JSONL and no database removes the current
database so the restored files import on the next read. Storage status counts
the database separately. Config `schema_version` stays 6.

**Verified:** a temp-home state backup restored one usage row after the
database and usage files were deleted. Tests confirm new usage, audit, and
inspector writes leave no new JSONL file.
