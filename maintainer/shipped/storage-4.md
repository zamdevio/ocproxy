# Storage — slice 4: usage on SQLite (2026-12-30)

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
