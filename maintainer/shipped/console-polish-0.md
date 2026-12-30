# Console polish 0 — dialogs, diffs, settings, toasts

**Landed 2026-12-31** on top of [dashboard-pass](./dashboard-pass-receipt.md).

## Dashboard (apps/web)

- Config page: API token and provider cards dropped; keys live in one list.
  Clicking a key opens a dialog editor (Set, confirmed Unset, read-only with
  `Edit on {page}` redirect for managed keys).
- Import dry-run: git-style diff (`DiffView` + `diffRows` — hunks, `+`/`−`,
  context, `··· N unchanged key(s) ···` gap markers, secret masking), shown in a
  wide dialog. Unknown config keys (not in the schema) are detected server-side
  (`/api/import` returns `unknown`), shown as a warning banner, and dropped on
  import.
- Backup restore: a wide dialog previews the file plan (overwrite / create /
  unchanged, sizes) before anything is written.
- Settings: Config export/import card removed (export lives on Config). Disk
  usage sizes use B/KB/MB/GB (`formatBytes`). Retention has one Clear data
  button opening a dialog to pick store (usage/logs/audit/inspector/everything)
  and window (7d–6mo) with explicit loss warnings. Inspector got its own
  section with the capture switch and Clear traces.
- Inspector header: Clear + confirm dialog removed; a Manage button opens
  Settings retention where clearing lives.
- Toasts: pointer enter/down or focus holds the countdown; leaving restarts the
  5s timer. Dialogs stay inside the screen and above the mobile bottom bar.

## Data plane / CLI

- Inspector replay no longer fails with `captured body is truncated or not
  valid JSON`: JSON request bodies up to `REPLAY_BODY_LIMIT` (256 KB) are stored
  whole (`replayRequestBody`); bigger captures keep the preview and replay
  reports "too large to store whole" (BUG-056).
- `tools_mode` default changed to `client` (schema); the global setting shows an
  OpenCode free-lane badge. New `free_lane.harness_prompt` (default on) drops
  the OpenCode harness system prompt when off, for clean-model use of the free
  lane (`buildFreeBody` accepts `{ harness }`).

## Verification

Biome 404 files clean, tsc clean per package, bun tests: 95 core / 139 proxy /
455 CLI / 38 web pass, build + smoke-artifact 14/14. Live checks on a sandbox
home: harness toggle both ways verified in captured trace bodies, retention
clear + storage endpoints, import `unknown` list. Primary instance restarted
atomically on the new bundle.
