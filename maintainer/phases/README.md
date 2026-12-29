# Phases

Open work only. Shipped phase designs and receipts live in [`../shipped/README.md`](../shipped/README.md). Durable maps under [`../systems/`](../systems/).

## Running lists

- [`bugs.md`](./bugs.md) — open defects. Blocker and high entries gate the next release.
- [`checklist.md`](./checklist.md) — decisions, small features, tweaks, and cleanup,
  including the upstream → provider rename.

## Open

1. [`console.md`](./console.md) — **in progress.** Merged dashboard-config and
   console-ui: finish CLI parity in the dashboard, apply the provider rename, and do the
   final UI pass.
2. [`port-conflict.md`](./port-conflict.md) — **queued.** Windows and WSL both default to
   7410: fail fast on address-in-use (never fall back), and name the occupant when it is
   another ocproxy ("from WSL" / "from Windows"). Verify WSL networking claims before code.
3. [`tailscale.md`](./tailscale.md) — **open follow-up:** bind to the tailnet IP only.
   Still not doing (tailnet IPs change on re-auth; WSL2 NAT); revisit if asked.
4. [`sweep.md`](./sweep.md) — **parallel-safe, proposed.** Route-by-route and page-by-page
   sweep of the whole dashboard contract: typed API layer, handler-level contract tests,
   and per-page intended-behavior fixes. See its parallel-safety rules before touching
   shared files.
5. [`storage.md`](./storage.md) — **proposed.** Centralized `bun:sqlite` state storage for
   usage, audit, and inspector metadata; file layout and retention caps stay intact.
6. [`non-chat-passthrough.md`](./non-chat-passthrough.md) — **proposed.** Gate translation
   to chat endpoints only; keep video/voice/image-gen/multipart traffic byte-identical.
7. [`provider-presets.md`](./provider-presets.md) — **proposed.** Separate provider
   presets from wire formats; three tiers (generic wire / curated preset / dedicated
   handler) with the boundary test.
8. [`session-affinity.md`](./session-affinity.md) — **proposed.** Per-conversation
   `x-opencode-session` derivation for clients that cannot send custom headers (Cursor
   on OpenCode Go/Console). Follow-up to `provider-presets.md`.
9. [`polish.md`](./polish.md) — **proposed.** Public surface: demo recording, README,
   docs site, and install scripts users can read before running.

## Proposed (starter docs)

- [`sweep.md`](./sweep.md) — contract sweep of the whole dashboard, route by route and
  page by page. Status: **proposed** (parallel-safe; detailed scope inside the doc).
- [`storage.md`](./storage.md) — centralized state storage. Status: **proposed** (SQLite
  for high-volume recorded state; detailed scope inside the doc).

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
| [`backup.md`](../shipped/backup.md) | [`backup`](../shipped/backup.md) |
| [`tunnel.md`](../shipped/tunnel.md) | [`exposure-lifecycle`](../shipped/exposure-lifecycle.md), [`tunnel-hostname`](../shipped/tunnel-hostname.md) |
| [`dashboard-sessions.md`](../shipped/dashboard-sessions.md) | [`exposure-lifecycle`](../shipped/exposure-lifecycle.md), [`tunnel-hostname`](../shipped/tunnel-hostname.md) |
| [`free-lane-gate.md`](../shipped/free-lane-gate.md) | [`free-lane-gate`](../shipped/free-lane-gate.md) |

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
