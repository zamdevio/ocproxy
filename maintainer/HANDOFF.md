# Agent handoff — ocproxy

You are continuing work on **ocproxy** at `/home/amf/Tools/ocproxy` (Bun monorepo:
`packages/core`, `packages/proxy`, `apps/cli`, `apps/web`; dashboard talks to the CLI
over `/api/*` routes; user-facing docs in `docs/`, internal plans in `maintainer/`).

**Freshness anchor:** this file was last synced at commit
**`be972d4` (2027-01-02 UTC)**. Check `git log --oneline -1` before trusting
the "Where the work stands" section — if HEAD has moved well past the anchor
without this file updating, treat the later commits as newer-than-handoff work
and re-read them first. (The sync commit itself naturally trails HEAD by one
commit; only real *work* commits after it indicate staleness.) Rule: **every
session ends by re-syncing this file to the new HEAD.**

## Repo map in 30 seconds

- `packages/core` — config (zod, schema migrations), paths, runtime ports
  (runtime-agnostic; Bun adapters under `runtime/bun/`), logger, errors.
- `packages/proxy` — data plane: request handler, upstream adapters
  (`upstreams/*`), protocol translation (Anthropic ⇄ OpenAI ⇄ Gemini), probes.
- `apps/cli` — published CLI (`@zamdevio/ocproxy`, bin `ocproxy`) + the unified
  server exposing `/api/*` for the dashboard. Thin composition root; business
  logic lives in packages.
- `apps/web` — Vite + React + TS dashboard. Talks only to `/api/*`.
- `docs/` — user-facing docs (`dashboard.md`, `endpoints.md`, `configuration.md`,
  `guides/`). `maintainer/` — contributor docs (you are here).
- Deeper maps: [`agents/architecture.md`](agents/architecture.md),
  [`systems/README.md`](systems/README.md).

## Where the work stands

**v0.5.0 is released and tagged** (2026-12-31; release workflow green, npm +
GitHub artifacts published, notes extended in `scripts/release/note.txt` before
tagging). Everything up to and including the presets work is in it.

Since `v0.5.0` there are **52 local commits on `main` (ahead of `origin/main`,
not pushed yet)**. v0.6.0 is prepared locally: versions are 0.6.0,
`scripts/release/note.txt` is written, and the gate is green. Shipped in this
batch:

- **Access tiers, onboarding, and BUG-057** — per-surface capability matrix with
  server-side 403 boundary and dashboard dialogs; first-pair setup wizard;
  truncated/empty 200 stream detection and first-chunk failover; pairing links
  honor `ui.expose*`.
- **Polish** — README rewrite around the new-user path, docs site refresh,
  release-hosted readable installers with version/dry-run, demo seed + fake
  provider + 65s `demo.mp4`/poster, package metadata/community files, final
  scan fixes. Receipts `maintainer/shipped/polish.md`, `deep-audit.md`.
- **Tailnet-IP-only bind (final planned Tailscale item)** — direct tailnet
  access binds the current tailnet IPv4 only (never `0.0.0.0`) with an
  automatic loopback companion listener, stale-IP refresh on re-auth, pairing
  serve publishing, dashboard/API parity, and tests. Receipt
  `maintainer/shipped/tailnet-bind.md`.
- **Deep audit round** — fixes across proxy/core (Node adapter, allowlist,
  mesh rules/context/token expiry, SSRF normalization, secrets headers, cache
  invalidation, concurrency 429, context truncation, Gemini/SSE translation,
  expiry fail-closed, fd cleanup), CLI/service/exposure (upgrade ordering and
  rollback, tunnel restart, session revoke-all, args/flags, backup crypto and
  rollback, logs, autostart, check semantics), and dashboard/web (CSRF icons,
  format overrides, confirmations, local-only gating, deep links, tables,
  mocks). Receipt `maintainer/shipped/deep-audit.md`.
- **Checklist completion** — removed legacy client aliases and token protocol
  field; replaced `requires_session` with `session_mode` (schema 9; Go/Console
  derive by default); provider probe model/post-create probe offer/no-usable-
  format list state; provider picker for node tokens; CSRF cache; collapsible
  toast stack; Failover scope copy; direct Anthropic IR decode plus extra chat
  field mappings; web client/routing tests; `node:sqlite` runtime specifier.
  Receipts `maintainer/shipped/checklist.md` and updated
  `maintainer/shipped/non-chat-passthrough.md`.

Gate green on `be972d4`: biome, knip, madge, expgov, typecheck, docs build,
915 tests (111 core + 190 proxy + 87 web + 527 CLI), `pnpm build`,
`bun scripts/smoke-artifact.ts`, `pnpm publish:check`, `versions:verify`
(0.6.0). Manual sandbox checks passed for v0.6 checklist UI (provider create
with default probe model + post-create probe offer, no-usable-format list
state, Nodes/Sessions provider picker, Failover copy), API shapes, probe,
node-token default, and config migration v7→9. Production service is restarted
on the final build at `127.0.0.1:7410`; `tailscale serve` points there.

## Work order from here

Canonical order lives in [`phases/README.md`](phases/README.md) ("Now") — always
re-check it. Summary:

1. **Push the batch** (52 commits, gate-green) and watch the workflows.
2. **Tag `v0.6.0`** when approved (versions and release notes are prepared;
   a `v*` tag runs release + npm publish). Do not tag without being asked.
3. No proposed phase or bug is open; [`phases/checklist.md`](phases/checklist.md)
   has no unchecked items. Next free bug ID **BUG-075**.
4. Manual GitHub-only item from polish: upload `apps/docs/public/og.png` as the
   repo social preview if not already set (description/homepage/topics updated
   via `gh repo edit`).

## Session-ending ritual (how this file stays fresh)

When wrapping a session (whether the work shipped or stalled mid-flight):

1. Land/fold everything clean; leave the tree without half-edited files.
2. Run the gate (below) or record honestly what is red and why.
3. Update **this file**: rewrite "Where the work stands" around the new
   `git log --oneline -1` hash + date, compress anything already reflected in
   `maintainer/shipped/` receipts, and keep only what the next agent cannot
   infer from receipts and phase docs.
4. Adjust the "Work order" list to what is actually next.

Staleness signal for readers: the anchor hash ≠ recent history ⇒ someone forgot
step 3; trust git over this file.

## Working rules

- One track at a time. Do not start a proposed phase while the current one is open.
- TDD per slice: write the failing test, implement, then run the full gate.
- Gate between slices (must be green before the next slice starts):
  `pnpm exec biome check` (repo root), per-package `tsc --noEmit`, `bun test` in
  `packages/core`, `packages/proxy`, `apps/cli`, `apps/web`, `pnpm build`,
  `bun scripts/smoke-artifact.ts`.
- Commit each slice locally (conventional commits; see
  [`agents/git.md`](agents/git.md)). Push only at a natural batch boundary with
  the gate green, then watch the remote workflows.
- Docs move with the work: user-facing pages in `docs/`, receipts in
  `maintainer/shipped/` (one file per area, indexed in
  [`shipped/README.md`](shipped/README.md); no numbered slice files). Phase docs
  are deleted on ship; their plans live on in the receipt.
- Naming rule: UI copy says **provider**, never "upstream" —
  `apps/cli/src/dashboard-naming.test.ts` enforces it.
- Durable lessons land in [`systems/`](systems/README.md), not in chat memory.

## Environment rules (do not break these)

- The **primary instance** runs on port **7410** from `~/.config/ocproxy`. This
  Cursor IDE routes its model traffic through it. Never kill or stop it; the only
  allowed restart is an atomic `ocproxy service restart` after `pnpm build`.
- The **cloudflared tunnel** (oc.zamdev.dev) is live and used in real time. Never
  stop or disable it.
- For isolated smoke tests use a throwaway `OCPROXY_HOME`-style sandbox on port
  7411 (`XDG_CONFIG_HOME/XDG_DATA_HOME/XDG_STATE_HOME/XDG_CACHE_HOME` under
  `/tmp`), run it detached with `setsid`, and delete it afterwards. Note:
  `capture` and `pair token --new` inside a sandbox need `XDG_DATA_HOME` pointed
  at the real `~/.local/share` for the OpenCode identity.
- Config schema: `packages/core/src/config.ts` (zod, schema_version 9 after the
  presets migration, managed by migrations). Secrets split into `secrets.json`
  (0600) on write; `***` in exports is restored from the current config on
  import.

Start by reading [`phases/README.md`](phases/README.md) and the phase doc for the
slice you pick, confirm the plan in one short message, then begin.
