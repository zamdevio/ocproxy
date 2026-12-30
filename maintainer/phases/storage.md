# Phase — Storage, capture, and retention

**Status: OPEN.** Slice 0 landed ([receipt](../shipped/storage-0.md)). Slice 1 landed ([receipt](../shipped/storage-1.md)). Slice 2 landed ([receipt](../shipped/storage-2.md)). Slice 3 landed ([receipt](../shipped/storage-3.md)). [`dashboard-pass.md`](../shipped/dashboard-pass.md) is done. Next is slice 4. Keep usage tracking on, give logs and inspector capture explicit
defaults, and stop recorded state from growing without a bound. SQLite stays the later
query upgrade. Retention and disk hygiene land first, on the current files, because
that is what actually fills the disk.

## Goal

The dashboard can show how much space ocproxy is using, every store has a retention
preset including **Never**, and a clear action can drop the last N days / weeks /
months. Usage rollups stay. Full request capture is opt-in. Service logs stay on by
default, with rotation.

## Grounded numbers

### 2026-12-29, this machine

| Store | Size | Notes |
|---|---|---|
| `share/inspector-media/` | 16 MB | recorded then as bodies |
| `share/inspector.jsonl` | 9.1 MB | uncapped in the then-running service |
| `state/logs/` | 1.5 MB | |
| `state/usage/*.jsonl` | 616 KB | |
| `state/audit.jsonl` | 148 KB | |

### 2026-12-30, same machine, after remeasure

| Store | Size | What it actually is |
|---|---|---|
| `share/inspector-media/` | 23 MB | **5,804 empty folders, 0 files**. `du` counts directory blocks |
| `share/inspector.jsonl` | 300 KB | 200 traces, the current cap |
| `state/usage/*.jsonl` | 830 KB | 14 day files, already pruned on write |
| `state/logs/` | 2.0 MB | `proxy.jsonl` 1.8 MB plus rotated text logs |
| `~/.local/share/ocproxy` total | 24 MB | almost all of it is those empty folders |
| `~/.local/state/ocproxy` total | 3.0 MB | |
| config | 32 KB | fine |

Overview's four APIs (`/api/status`, `/api/tokens`, `/api/usage`, `/api/providers`)
took **14ms** against a copy of this usage + inspector data. Current file size is not
why Overview sat on skeletons. The disk problem is still real: empty media folders
from [BUG-044](./bugs.md), orphan folders whose traces already left the 200-line
window, and no user-facing retention controls.

`readUsage()` still re-parses 7 days of JSONL on every Overview load (~21ms today).
`recordTrace()` still rewrites the whole inspector file on every request. Those stay
in the SQLite slices.

Usage `ms` is time until the provider response starts ([D5](./checklist.md)), not
full stream duration. Retention does not change that meaning.

## Capture defaults (D4)

| Store | Default | Why |
|---|---|---|
| Usage rollups (`state/usage/*.jsonl`) | **on** | Overview / Usage / `/metrics` need counts, latency, bytes. No bodies. |
| Service logs (`proxy.log`, `cloudflared.log`) | **on** | Needed to debug the service. Size rotation already exists. |
| Audit (`audit.jsonl`) | **on** | Control-plane history. Small. |
| Inspector traces + bodies + media | **off until enabled** | This is the expensive, sensitive capture. Inspector page stays, empty until the user turns it on. |

Turning inspector on is a Settings + `ocproxy config` switch, local-only to change.
Existing homes keep their current files; the new default applies to new installs and
to a home that has never set the key.

## Retention presets

One vocabulary everywhere: `never`, `7d`, `30d`, `90d`, `6mo`. Per store, not one
global number.

Proposed defaults:

- usage: `30d` (`never` allowed; Overview still reads the kept window)
- logs: `14d` plus the existing 5 MB / 3-file rotate
- audit: `30d`
- inspector: `7d` and the existing 200-trace cap, whichever hits first

`never` means no time prune. The inspector 200-trace cap still applies unless a later
slice raises it on purpose.

Clear actions, separate from the preset:

- clear usage older than N days / weeks / months
- clear logs older than …
- clear inspector traces + media older than …
- clear all inspector
- sweep orphan `inspector-media/` folders that no remaining trace references

Settings shows bytes used by config, usage, inspector, media, logs, audit, and total.
CLI: `ocproxy storage status|clear`.

## SQLite (later slices)

Unchanged destination: `bun:sqlite`, one `state/ocproxy.db`, WAL, usage / audit /
inspector metadata in tables, bodies and media stay files. Do this after retention
works on the current files. A database without retention still grows.

### Moves into the DB

- **`requests`** — usage events, indexed on `ts` / `client` / `upstream`
- **`audit`** — same shape as `audit.jsonl`
- **`inspector_traces`** — metadata rows; `media_path` points at files

### Stays as files

- `config.json` + `secrets.json`
- `inspector-media/` bodies
- `logs/`
- sessions, nodes, models cache, completions, fingerprint

Schema sketch, migration, backup, and downgrade notes from the 2026-12-29 draft still
apply when the SQLite slices start. Config `schema_version` is already 6; the bump
happens in the SQLite slice, not in the retention slices.

## Slices

- **Slice 0 — hygiene.** Create a media folder only when a file is written (BUG-044).
  Sweep orphan media folders. Settings/CLI storage status with byte counts. Tests
  with a temp home.
- **Slice 1 — capture defaults.** `storage.inspector.enabled` default false for new
  homes. Usage and logs stay on. Inspector page empty-state explains how to enable.
- **Slice 2 — retention presets + clear.** Config keys, Settings UI, `ocproxy storage`,
  periodic prune, manual clear by age. `never` honored. Docs.
- **Slice 3 — core db module.** `packages/core/src/db.ts`, schema, in-memory tests.
- **Slice 4 — usage on SQLite.** Import JSONL, CLI + `/api/usage` + `/metrics`.
- **Slice 5 — audit + inspector on SQLite.** Retention deletes rows and media together.
- **Slice 6 — backup + cleanup.** Round-trip through the DB; remove JSONL writers.

Each slice ends with the full local CI gate green.

## Parallel safety

- Slices 0–2 touch `packages/proxy/src/inspector.ts`, usage/log prune helpers,
  Settings, and a new storage control module. Do not overlap proxy work.
- SQLite slices own `packages/core/src/{db,usage,audit,paths}.ts` and the write hooks.
- `apps/web` Settings changes should land when [`dashboard-cache.md`](./dashboard-cache.md)
  and [`sweep.md`](./sweep.md) are not editing Settings.

## Verification

- Slice 0: a chat request with no attachment leaves no media folder; an orphan folder
  is removed; status bytes match `du` within directory-block noise.
- Slice 1: new home records usage and logs, writes no inspector traces until enabled.
- Slice 2: seed N days, prune to the preset, `never` keeps all, clear-older-than
  deletes only that window, media files go with their traces.
- SQLite: usage totals match the JSONL reader; backup export → wipe → import.

## Not doing

- Putting request bodies in SQLite.
- Turning usage tracking off by default.
- A full VACUUM on the request path.
