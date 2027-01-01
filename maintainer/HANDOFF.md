# Agent handoff — ocproxy

You are continuing work on **ocproxy** at `/home/amf/Tools/ocproxy` (Bun monorepo:
`packages/core`, `packages/proxy`, `apps/cli`, `apps/web`; dashboard talks to the CLI
over `/api/*` routes; user-facing docs in `docs/`, internal plans in `maintainer/`).

**Freshness anchor:** this file was last synced at commit
**`327dd36` (2027-01-01 UTC)**. Check `git log --oneline -1` before trusting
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

Since `v0.5.0` there are **46 local commits on `main` (ahead of `origin/main`,
not pushed yet)**. The first 31 landed the bind coherence, non-chat passthrough,
provider identity + presets / console rework, usage timezone bucketing
(BUG-058), and session affinity. The latest 15:

- **Trace cap + inspector/usage tweaks** — `storage.inspector.trace_cap`,
  `session-affinity` guide + demo seed docs, and the T1–T5 console tweaks:
  `?section=` deep links (T1), consolidated Inspector capture block with
  confirmed clear and `trace_cap` exposure (T2, preserving another agent's
  uncommitted draft), Config `?section=` redirects (T4), Usage settings block
  and Manage link (T3), exposure-aware bottom-left Pairing mint surface chooser
  with cached QRs (T5), Settings section quick-nav. Receipt
  `maintainer/shipped/ui-tweaks.md`; `BUG-054` closed (Avg TTFB labels).
- **Chat payload normalization** — wire-aware request normalization for OpenAI,
  Anthropic, Gemini; tool-turn translation fixes; target-wire
  `formats[].base_url`; mesh failover headers/body (BUG-041); session gate
  honors static/custom/derived sessions including Gemini hints; inspector replay
  normalization. Receipt `maintainer/shipped/request-normalization.md`.

Full gate green on `327dd36`: biome, knip, madge, expgov, typecheck, 859 tests
(364 core/proxy/web isolated + 495 CLI), `pnpm build`, `bun scripts/smoke-artifact.ts`.

CI on `origin/main` is green (ci / architecture / Exports). The unpushed batch
should go out at the next natural boundary after a local gate pass.

## Work order from here

Canonical order lives in [`phases/README.md`](phases/README.md) ("Now") — always
re-check it. Summary:

1. **Push the batch** (46 commits, gate-green) and watch the workflows.
2. [`phases/access-tiers.md`](phases/access-tiers.md) — **next canonical phase**:
   per-surface permission matrix (`ui.access.<surface>.<capability>`), default-deny
   writes on public surfaces, server-side 403 boundary, disabled-with-reason UI.
   Slices 0–4 are laid out in the doc.
3. [`phases/onboarding.md`](phases/onboarding.md) — first-pair setup page;
   depends on `access-tiers` presets.
4. [`phases/polish.md`](phases/polish.md) — public surface, demo recording, README
   and docs-site refresh; do last after the console and permissions settle.
5. Remaining low bug: BUG-044 (Gemini inspector details) in
   [`phases/bugs.md`](phases/bugs.md) (next free ID BUG-058).
6. Remaining exposure tweak: CLI `pair url/start/rotate` and `printTokenLinks`
   must honor `ui.expose*` (the Pairing page chooser and `?section=` anchors are
   shipped).

Also queued in [`phases/tailscale.md`](phases/tailscale.md): bind to the tailnet
IP only (deprioritized; revisit if asked).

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
- Config schema: `packages/core/src/config.ts` (zod, schema_version 7 after the
  presets migration, managed by migrations). Secrets split into `secrets.json`
  (0600) on write; `***` in exports is restored from the current config on
  import.

Start by reading [`phases/README.md`](phases/README.md) and the phase doc for the
slice you pick, confirm the plan in one short message, then begin.
