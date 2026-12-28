# Phase — Full backup / restore (done)

**Status: DONE (2026-12-28).** Receipt: [`../shipped/backup.md`](../shipped/backup.md).
User guide: [`docs/guides/backup.md`](../../docs/guides/backup.md).

Thin **`ocproxy config export`** stays forever: redacted `config.json` twin for scripts and diffs. This phase is the **first-class migrate path**.

## Why

Day-to-day storage is split on purpose:

| Location | Holds |
|----------|--------|
| `config.json` | Non-secret settings (exportable) |
| `secrets.json` (0600, beside config) | Upstream keys, legacy plaintext tokens, etc. |
| data / state / logs dirs | `nodes.json`, usage, sessions, logs |

A single merged config file for daily use makes secrets easy to leak. A **backup zip** is the place to unify selected members when the user opts in.

## Decisions (locked)

- **Bundles:** `config`, `secrets`, `nodes`, `state`, `logs`. Default export `config` + `state`.
- **Encryption:** whole-archive password (scrypt + AES-256-GCM, `.ocbackup`). Required
  when `secrets` or `nodes` is included unless `--plaintext`; plain `.zip` otherwise
  (`--encrypt` to seal anyway).
- **Import:** overwrite selected bundles only, with `--dry-run` and an explicit confirm
  (`--yes` or TTY prompt). Safety copy of replaced files before writing; rollback if the
  restored config does not load.
- **Dashboard:** Backup page with the same bundles; secrets and nodes only from the
  local surface.

## Follow-ons (not scheduled)

- Merge strategies on import (deep-merge config/secrets; nodes/clients by name with a
  win rule; per-bundle existing-wins / incoming-wins / skip).

## Relationship to `config export`

| Command | Role |
|---------|------|
| `config export` | Redacted config JSON to stdout or `--save-to`; no secrets |
| `backup export` | Full selectable archive; secrets only if chosen + password |

## Out of scope

- Merging secrets into `config.json` for normal operation
- Dropping `config export`
- Auto-including secrets without an explicit bundle pick
