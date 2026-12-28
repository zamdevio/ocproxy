# Backup and restore (2026-12-28)

Phase: [`../phases/backup.md`](../phases/backup.md). User guide:
[`docs/guides/backup.md`](../../docs/guides/backup.md).

- **Bundles.** `config`, `secrets`, `nodes`, `state`, `logs` (`backup.ts` `BUNDLES`).
  Default export is `config` + `state`; `--include`, `--all`. Members are fixed paths
  per bundle; directories (usage, logs, inspector media) are walked.
- **Archive.** Own zip writer/reader (`zip.ts`, deflate or stored, CRC checked) with an
  `ocproxy-backup.json` manifest carrying sha256 per file.
- **Sealing.** Whole-archive password: `OCPXBAK1` magic, JSON header (scrypt
  N=2^17 r=8 p=1, salt, iv), AES-256-GCM with the prefix as AAD. Open caps N at 2^20.
  Secrets and nodes require a password unless `--plaintext`; other bundles stay a
  plain `.zip` unless `--encrypt`.
- **Import.** Overwrite selected bundles only (`--only`), `--dry-run` plan
  (`create` / `overwrite` / `unchanged`), `--yes` or a TTY confirm. Replaced files go
  to `state/backups/pre-import-<ts>.zip` first; writes are temp + rename at 0600;
  config/secrets restores re-run `loadConfig` and roll back on failure. Unknown member
  paths and `..` are refused; manifest hash mismatch fails the open.
- **Password input.** `--password-file`, `OCPROXY_BACKUP_PASSWORD`, hidden prompt
  (`prompt.ts`). Never logged.
- **Dashboard.** Backup page + `GET /api/backup`, `POST /api/backup/export`,
  `POST /api/backup/import` (`commands/backup-api.ts`). Secrets and nodes are
  local-surface only for export and import (403 over tunnel / tailnet).
- **Restart.** A running service hot-reloads `config.json`; restored secrets, nodes, and
  sessions need `ocproxy service restart` (CLI row / dashboard hint).
- **Not doing (v1):** merge strategies on import.

**Verified live** (isolated homes): CLI export default / `--all` refused without password /
sealed export, wrong password, dry run, non-TTY refusal, apply at 0600, re-run unchanged.
API on a local and a tunnel Host: local export + restore with safety copy; tunnel Host
lists only config/state/logs and gets 403 for secrets on export and import.

Tests: `zip.test.ts` (incl. `unzip -t`), `backup.test.ts` (round trip, modes, wrong
password, tampered header, `only` + safety copy, rollback, traversal, manifest mismatch).
