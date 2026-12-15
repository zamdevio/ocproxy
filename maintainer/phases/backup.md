# Phase — Full backup / restore (open)

**Status: OPEN (doc only).** Implement later; not part of the current wrap-up.

Thin **`ocproxy config export`** stays forever: redacted `config.json` twin for scripts and diffs. This phase is the **first-class migrate path**.

## Why

Day-to-day storage is split on purpose:

| Location | Holds |
|----------|--------|
| `config.json` | Non-secret settings (exportable) |
| `secrets.json` (0600, beside config) | Upstream keys, legacy plaintext tokens, etc. |
| data / state / logs dirs | `nodes.json`, usage, sessions, logs |

A single merged config file for daily use makes secrets easy to leak. A **backup zip** is the place to unify selected members when the user opts in.

## Product shape (later)

### CLI

- `ocproxy backup export` — write a `.zip` under a path the user chooses (default under the CLI path set or cwd).
- `ocproxy backup import` — restore from that zip.
- Selectable **bundles** (checklist / flags), for example:
  - `config` — redacted or as-stored non-secret config
  - `secrets` — only when explicitly selected
  - `nodes` — `nodes.json` / pool inventory
  - `state` — usage, sessions, service records as applicable
  - `logs` — optional, often large
- **Opt-in password encryption** on the zip. No password → still a zip; warn if `secrets` is included plaintext.
- Web: full twin later (Settings or a Backup page) — same bundles, download/upload zip.

### Import behavior — open for discussion

Do **not** lock a single strategy in code until product picks one. Document options for implementers:

1. **Overwrite** — incoming member replaces on-disk files (simple migrate).
2. **Merge** — deep-merge config/secrets; nodes/clients by name with a win rule.
3. **User control** — per-bundle or per-record: existing wins / incoming wins / skip.

Default recommendation for v1 implementation: **overwrite selected members only**, with `--dry-run` and an explicit confirm; merge strategies as follow-on flags.

### Relationship to `config export`

| Command | Role |
|---------|------|
| `config export` | Redacted config JSON to stdout or `--save-to`; no secrets |
| `backup export` | Full selectable archive; secrets only if chosen + prefer password |

## Out of scope until this phase executes

- Merging secrets into `config.json` for normal operation
- Dropping `config export`
- Auto-including secrets without an explicit bundle pick

## Done when (implementation)

- CLI export/import zip with selectable members and optional password
- Web surface for the same
- Docs (`docs/guides/backup.md` or similar) + help snapshots
- Import strategy chosen and documented (update this file when locked)
