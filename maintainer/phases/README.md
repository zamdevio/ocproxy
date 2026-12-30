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

1. [`storage.md`](./storage.md) — slices 0–6 landed. Lows 041, 044, 054 are still open
   (056: replay body cap landed 2026-12-31, verify once then move to shipped).
2. [`usage-read.md`](./usage-read.md) — **proposed.** `GET /v1/usage` for API tokens
   with a `usage` scope. After storage.
3. [`console-compact.md`](./console-compact.md) — **proposed.** Icon buttons for
   Refresh and table row actions.
4. [`console-tables.md`](./console-tables.md) — **proposed.** Shared table, page
   sizes, and server-backed pagination. After compact controls. Includes the
   Overview tables (see its Deferred list).
5. [`console-layout.md`](./console-layout.md) — **proposed.** Phone and tablet
   layout, one sidebar group per slice. Its Deferred list has the toast stack cap
   and Settings card reflow left from [console-polish-0](../shipped/console-polish-0.md).
6. [`dashboard-cache.md`](./dashboard-cache.md) — **proposed.** Shared page cache so
   navigation reuses the last payload; Refresh still refetches.
7. [`sweep.md`](./sweep.md) — **proposed.** Route and page contract sweep.
8. [`non-chat-passthrough.md`](./non-chat-passthrough.md) — **proposed.**
9. [`provider-presets.md`](./provider-presets.md) — **proposed.** Preset icons go in
   `apps/web/src/assets/providers/`, next to `assets/os/`.
10. [`session-affinity.md`](./session-affinity.md) — **proposed.** Follow-up to presets.
11. [`polish.md`](./polish.md) — **proposed.** Public surface, after the console is
    closed.

[`tailscale.md`](./tailscale.md) stays an open follow-up: bind to the tailnet IP only.
Still not doing (tailnet IPs change on re-auth; WSL2 NAT); revisit if asked.

## Proposed (starter docs)

- [`storage.md`](./storage.md) — capture, retention, disk status, then SQLite.
- [`usage-read.md`](./usage-read.md) — token-scoped usage read on the data plane.
- [`dashboard-cache.md`](./dashboard-cache.md) — reuse page data across navigation.
- [`console-compact.md`](./console-compact.md) — icon actions, compact tables.
- [`console-tables.md`](./console-tables.md) — shared tables and server pagination.
- [`console-layout.md`](./console-layout.md) — small-screen page layout.
- [`sweep.md`](./sweep.md) — contract sweep of the whole dashboard.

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

## Done — archived to [`../shipped/`](../shipped/)

Finished phase designs moved to `maintainer/shipped/` (their historical decisions are
preserved there; receipts link to them from `shipped/README.md`):

| Phase design | Receipt(s) |
|--------------|------------|
| [`protocol-translation.md`](../shipped/protocol-translation.md) | [`protocol-translation-0`](../shipped/protocol-translation-0.md), [`protocol-translation`](../shipped/protocol-translation.md) |
| [`translation-hardening.md`](../shipped/translation-hardening.md) | [`4673f59`](https://github.com/zamdevio/ocproxy/commit/4673f59), [`12b019e`](https://github.com/zamdevio/ocproxy/commit/12b019e) |
| [`dashboard-config.md`](../shipped/dashboard-config.md) slices 0–5 | [`0`](../shipped/dashboard-config-0.md), [`1`](../shipped/dashboard-config-1.md), [`2`](../shipped/dashboard-config-2.md), [`3`](../shipped/dashboard-config-3.md), [`4`](../shipped/dashboard-config-4.md), [`5`](../shipped/dashboard-config-5.md) |
| [`console-ui.md`](../shipped/console-ui.md) | [`b7544e9`](https://github.com/zamdevio/ocproxy/commit/b7544e9) |
| [`console.md`](../shipped/console.md) | [`console-close`](../shipped/console-close.md) |
| [`backup.md`](../shipped/backup.md) | [`backup`](../shipped/backup.md) |
| [`tunnel.md`](../shipped/tunnel.md) | [`exposure-lifecycle`](../shipped/exposure-lifecycle.md), [`tunnel-hostname`](../shipped/tunnel-hostname.md) |
| [`dashboard-sessions.md`](../shipped/dashboard-sessions.md) | [`exposure-lifecycle`](../shipped/exposure-lifecycle.md), [`tunnel-hostname`](../shipped/tunnel-hostname.md) |
| [`free-lane-gate.md`](../shipped/free-lane-gate.md) | [`free-lane-gate`](../shipped/free-lane-gate.md) |
| [`console-controls.md`](../shipped/console-controls.md) | [`0`](../shipped/console-controls-0.md), [`1`](../shipped/console-controls-1.md), [`2`](../shipped/console-controls-2.md) |
| [`port-conflict-design.md`](../shipped/port-conflict-design.md) | [`port-conflict`](../shipped/port-conflict.md) |
| [`dashboard-pass.md`](../shipped/dashboard-pass.md) | [`dashboard-pass-receipt`](../shipped/dashboard-pass-receipt.md) |
| — | [`console-polish-0`](../shipped/console-polish-0.md) (dialogs, git-style diff, retention dialog, replay cap, harness toggle; 2026-12-31) |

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
| 8 | Configuration backup and recovery | **Shipped** — [`backup.md`](../shipped/backup.md) |
| 9 | Notifications and alerts | Not reviewed |
| 10 | Extensible provider architecture | Not reviewed; no plugin system unless the review justifies one |
| 11 | SDK and developer integration | Not reviewed |
| 12 | Multi-instance management | Not reviewed; must not overlap the provider mesh |

Provider-first mesh design lives under [`../systems/provider-mesh.md`](../systems/provider-mesh.md); receipt [`../shipped/provider-mesh.md`](../shipped/provider-mesh.md).

Commit as each slice lands, behind the gate above. No release and no `v*` tags unless asked.
