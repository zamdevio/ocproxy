# Storage — slice 0: disk hygiene (2026-12-30)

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
