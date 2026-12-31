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

1. [`usage-read.md`](./usage-read.md) — **DONE.** `GET /v1/usage` with a
   `usage` scope, own-rows filtering, scope boundaries both ways; receipt
   [`../shipped/usage-read.md`](../shipped/usage-read.md).
2. [`console-tweaks.md`](./console-tweaks.md) — **DONE.** Blocked-surface error
   card, expose-toggle lock-out safety, Save Settings scoped to Network & Session,
   autosaving Free lane section; follow-ups (toast-hold fix, harness-prompt default
   off) landed 2026-12-31.
3. [`console-compact.md`](./console-compact.md) — **DONE.** Icon buttons for
   Refresh and row actions; receipt [`../shipped/console-compact.md`](../shipped/console-compact.md).
4. [`console-tables.md`](./console-tables.md) — **DONE.** Shared table + pager,
   server-backed tokens pagination, routing/list tables converted; receipt
   [`../shipped/console-tables.md`](../shipped/console-tables.md).
5. [`console-layout.md`](./console-layout.md) — **proposed.** Phone and tablet
   layout, one sidebar group per slice. Its Deferred list has the toast stack cap
   and Settings card reflow left from the console polish work
   ([`../shipped/console.md`](../shipped/console.md)).
6. [`dashboard-cache.md`](./dashboard-cache.md) — **proposed.** Shared page cache so
   navigation reuses the last payload; Refresh still refetches.
7. [`sweep.md`](./sweep.md) — **proposed.** Route and page contract sweep.
8. [`non-chat-passthrough.md`](./non-chat-passthrough.md) — **proposed.**
9. [`provider-presets.md`](./provider-presets.md) — **proposed.** Preset icons go in
   `apps/web/src/assets/providers/`, next to `assets/os/`.
10. [`session-affinity.md`](./session-affinity.md) — **proposed.** Follow-up to presets.
11. [`polish.md`](./polish.md) — **proposed.** Public surface, after the console is
    closed.
11. [`access-tiers.md`](./access-tiers.md) — **proposed.** Permission matrix per
    surface: local full access, public surfaces read-only by default with per-
    capability opt-in (`ui.access.<surface>.<capability>`), disabled-with-reason
    dialogs, server-side 403s as the boundary. Agreed 2026-12-31, no code yet.
12. [`onboarding.md`](./onboarding.md) — **proposed.** First-pair setup page
    (`ui.onboarded` flag, presets: local only / tailnet / public tunnel / custom),
    posting through the normal settings API. Sits after `access-tiers` — its
    Custom preset reuses the access matrix. Agreed 2026-12-31, no code yet.

Exposure & pairing tweaks (decided 2026-12-31, tracked in the checklist):

- CLI pairing/token links (`pair url`, `pair start`, `pair rotate`,
  `printTokenLinks`) must honor `ui.expose`, `ui.expose_tailscale`, and
  `ui.expose_cloudflared` — disabled surfaces are omitted or marked blocked;
  data-plane `/v1/*` stays reachable.
- Pairing page gets a mint-surface chooser (local / tailnet / tunnel); picking a
  disabled public surface opens a guidance dialog linking to Settings.
- Section anchors: Settings sections get `id`s and a `#/settings#<section>`
  deep link (Inspector "Manage" → retention, pairing → network/exposure), then
  the pattern is documented for other pages. Slot into the console phases above
  (`console-compact` / `console-layout`) or do it as a standalone small tweak
  before `usage-read`.

[`tailscale.md`](./tailscale.md) stays an open follow-up: bind to the tailnet IP only.
Still not doing (tailnet IPs change on re-auth; WSL2 NAT); revisit if asked.

## Gate between pieces of work

Each slice ends with the full local CI clean: lint, knip, `madge:circular`, expgov,
typecheck, test, build, `bun scripts/smoke-artifact.ts`. The next slice does not start
while it is red. Slices are committed locally as they land and are not pushed one by one;
the work runs through the remaining console slices without waiting on GitHub
runners in between.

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
