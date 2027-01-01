# Phases

Open work only. Shipped phase designs and receipts live in [`../shipped/README.md`](../shipped/README.md). Durable maps under [`../systems/`](../systems/).

## Running lists

- [`bugs.md`](./bugs.md) — open defects. Blocker and high entries gate the next release.
- [`checklist.md`](./checklist.md) — decisions, small features, tweaks, and cleanup,
  including the provider rename.
## Open

Work one track at a time. Do not start a proposed phase while the current track is
open, and do not fold two proposed phases into one slice.

**Now**

Landed, receipts in [`../shipped/README.md`](../shipped/README.md) (phase docs
removed 2026-12-31 — plans live in their receipts): storage, usage-read,
console-tweaks, console-compact, console-tables, console-layout, dashboard-cache,
console-sweep (route and page contract sweep, 20 dispatch-level contract tests
through the unified handler), bind-coherence (config `host` is the single bind
authority; upgrade hardening: orphan reap, retry, rollback; confirm-to-widen;
one-click rebind), non-chat-passthrough (chat-only translation gate; raw byte
pass-through for media/embeddings routes).

Landed with provider-presets: curated registry (`packages/core/src/provider-presets.ts`),
schema 7 (`openai-compatible` → `openai`), CLI `provider add --preset`, dashboard
gallery (receipt `../shipped/provider-presets.md`; phase doc removed 2026-12-31).
Landed session affinity: x-opencode-session derivation wired into candidate adapter
and retry path for opencode-go/console (receipt `../shipped/session-affinity.md`;
phase doc removed 2026-12-31).
Landed UI/UX tweaks T1–T5 (`../shipped/ui-tweaks.md`) and request payload normalization
(`../shipped/request-normalization.md`, BUG-041, BUG-054): `?section=` deep links,
consolidated Inspector capture and Usage settings, Config section redirects, exposure-aware
Pairing mint surface chooser.
Deferred cosmetic bit: preset icons in `apps/web/src/assets/providers/` next to
`assets/os/` — the gallery renders fine with text cards today.

Canonical order for the remaining proposed phases below: **access-tiers** → **onboarding**
→ **polish** (demo and public-surface docs last, after the console and permissions settle).

1. [`access-tiers.md`](./access-tiers.md) — **proposed.** Permission matrix per
   surface: local full access, public surfaces read-only by default with per-
   capability opt-in (`ui.access.<surface>.<capability>`), disabled-with-reason
   dialogs, server-side 403s as the boundary. Agreed 2026-12-31, no code yet.
2. [`onboarding.md`](./onboarding.md) — **proposed.** First-pair setup page
   (`ui.onboarded` flag, presets: local only / tailnet / public tunnel / custom),
   posting through the normal settings API. Sits after `access-tiers` — its
   Custom preset reuses the access matrix. Agreed 2026-12-31, no code yet.

Remaining exposure & pairing tweak (decided 2026-12-31, tracked in the checklist):

- CLI pairing/token links (`pair url`, `pair start`, `pair rotate`,
  `printTokenLinks`) must honor `ui.expose`, `ui.expose_tailscale`, and
  `ui.expose_cloudflared` — disabled surfaces are omitted or marked blocked;
  data-plane `/v1/*` stays reachable.

Done with T1–T5 (`../shipped/ui-tweaks.md`): the Pairing page mint-surface chooser
disables exposed-off surfaces, and Settings sections use `?section=` deep links.

[`tailscale.md`](./tailscale.md) stays an open follow-up: bind to the tailnet IP only.
Still not doing (tailnet IPs change on re-auth; WSL2 NAT); revisit if asked.

## Gate between pieces of work

Each slice ends with the full local CI clean: lint, knip, `madge:circular`, expgov,
typecheck, test, build, `bun scripts/smoke-artifact.ts`. The next slice does not start
while it is red. Slices are committed locally as they land and are not pushed one by one;
the work runs through the remaining console slices without waiting on GitHub runners in between.

A push happens once per batch, at a natural stopping point (several slices done and
locally green, or the end of a phase). The batch is pushed only when the local CI is clean
on its head commit. The remote workflows for that push (ci, architecture, and Exports
when its paths changed) are then checked; a red runner is fixed before the next batch is
pushed.

## Deferred: architecture review (not planned yet)

The 2026-12-18 review prompt asked for a classified roadmap with one phase doc per
approved initiative. It was set aside for the exposure batch and has not been done. None
of these has been classified (already there / partial / gap / not recommended) yet; that
is the first step when the review is picked up.

| # | Initiative | Known state |
|---|------------|-------------|
| 1 | Provider ecosystem and upstream presets | Built-in registry exists ([`../shipped/upstreams-builtins.md`](../shipped/upstreams-builtins.md)); protocol translation widens which clients fit which upstreams |
| 2 | Routing and failover strategies | Same-type failover and egress walk exist; cross-type failover is out of scope for protocol translation |
| 3 | Context management | Context budgeting exists ([`../shipped/context-upgrade-metrics.md`](../shipped/context-upgrade-metrics.md)) |
| 4 | Policy expressiveness and explainability | Typed policies and per-client `tools_mode` exist |
| 5 | Cost analytics and budgeting | Not reviewed |
| 6 | Provider health and diagnostics | Not reviewed |
| 7 | Observability and request tracing | Inspector traces and audit exist; not reviewed beyond that |
| 8 | Configuration backup and recovery | **Shipped** — [`../shipped/backup.md`](../shipped/backup.md) |
| 9 | Notifications and alerts | Not reviewed |
| 10 | Extensible provider architecture | Not reviewed; no plugin system unless the review justifies one |
| 11 | SDK and developer integration | Not reviewed |
| 12 | Multi-instance management | Not reviewed; must not overlap the provider mesh |

Provider-first mesh design lives under [`../systems/provider-mesh.md`](../systems/provider-mesh.md); receipt in [`../shipped/nodes.md`](../shipped/nodes.md).

Commit as each slice lands, behind the gate above. No release and no `v*` tags unless asked.
