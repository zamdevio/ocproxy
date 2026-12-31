# Agent handoff — ocproxy

You are continuing work on **ocproxy** at `/home/amf/Tools/ocproxy` (Bun monorepo:
`packages/core`, `packages/proxy`, `apps/cli`, `apps/web`; dashboard talks to the CLI
over `/api/*` routes; user-facing docs in `docs/`, internal plans in `maintainer/`).

**Freshness anchor:** this file was last synced at commit
**`fe185d3` (2026-12-31 UTC)**. Check `git log --oneline -1` before trusting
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

Since `v0.5.0` there are **31 local commits on `main` (ahead of `origin/main`,
not pushed yet)** landing in this order:

1. **Bind coherence** — config `host` is the single bind authority; confirmed
   widen-to-`0.0.0.0` with a UI warning + one-click rebind; tailscale page
   coherent with the bind; upgrade hardening (orphan reap, retry, rollback).
   Receipt `maintainer/shipped/bind-coherence.md`.
2. **Non-chat passthrough** — chat-only translation gate; media/embedding routes
   pass bytes raw; `?model=` provider selection on media routes; translation
   drops audited. Receipt `maintainer/shipped/non-chat-passthrough.md`.
3. **Provider identity + presets, console face-lift** — the big UI batch:
   - Provider preset registry (`packages/core/src/provider-presets.ts`),
     schema 7 (`openai-compatible` → `openai`), `provider add --preset`,
     dashboard Add-Provider gallery with brand icons
     (`apps/web/src/assets/providers/`).
   - Per-format base URLs (`formats[].base_url`) end to end — config, proxy wire
     resolution, format probes, editor UI.
   - Custom provider icon API `GET/PUT/DELETE /api/providers/:name/icon`
     (≤256 KiB, magic-sniffed, SVG sandboxed by CSP).
   - Deterministic monogram fallback (`monoAvatar.ts`), shared
     `ProviderIcon.tsx` used everywhere providers appear.
   - API tokens table: name+prefix+format glyphs merged, `status` dropped from
     storage/API/UI, throttled `last_used` tracking
     (`packages/core/src/tokens/node-seen.ts`, 60s flush debounce), provider
     icon stack (3 + `+N` dialog → `#/providers?item=`), 3-dots `RowMenu`,
     "No expiry" wording.
   - Policies tables got the same treatment; Nodes page is now a device-card
     grid (status chip, fingerprint, usage meter, action row); Egress page is a
     card grid with a direct/allowlist banner and scheme badges.
   - Docs refreshed: `docs/dashboard.md`, `docs/endpoints.md`.
   - Verified: biome clean, tsc clean, 103 core / 159 proxy / 492 CLI / 60 web
     tests green, `pnpm build` clean. Tests updated to the new UI contract in
     `dataTable.test.ts` / `compactControls.test.ts` (Nodes + Egress are
     card-grid pages; the Nodes minted-list intentionally stays a DataTable).

CI on `origin/main` is green (ci / architecture / Exports). The unpushed batch
should go out at the next natural boundary after a local gate pass.

## Work order from here

Canonical order lives in [`phases/README.md`](phases/README.md) ("Now") — always
re-check it. Summary:

1. **Push the batch** (31 commits, gate-green) and watch the workflows.
2. [`phases/session-affinity.md`](phases/session-affinity.md) — **next active
   phase (PROPOSED, not started)**: derive a stable `x-opencode-session` for
   clients that cannot send headers (OpenCode Go/Console, Cursor BYOK). Tier-3
   handler work; design rationale is in the phase doc.
3. [`phases/polish.md`](phases/polish.md) — proposed, after the console closes.
4. [`phases/access-tiers.md`](phases/access-tiers.md) — agreed 2026-12-31, no
   code: per-surface permission matrix, server-side 403 boundaries.
5. [`phases/onboarding.md`](phases/onboarding.md) — agreed 2026-12-31, no code:
   first-pair setup page; sits after access-tiers.
6. Open low bugs (BUG-041, BUG-044, BUG-054) ride along with Overview /
   inspector work; check [`phases/bugs.md`](phases/bugs.md) for the live list
   (next free ID BUG-057).
7. Exposure & pairing tweaks decided 2026-12-31 (CLI pairing honors `ui.expose*`,
   pairing-page mint-surface chooser, `#/settings#<section>` anchors) — tracked
   in [`phases/checklist.md`](phases/checklist.md), slot into a console slice or
   a standalone tweak.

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
