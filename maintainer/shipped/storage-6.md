# Storage — slice 6: backup and JSONL cleanup (2026-12-31)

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
