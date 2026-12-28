# Phases

Open work only. Shipped receipts live in [`../shipped/README.md`](../shipped/README.md). Durable maps under [`../systems/`](../systems/).

## Open

Work order (agreed 2026-12-28, batched from slice 3 on): finish dashboard-config slice by
slice, then protocol translation, then port-conflict. Slices are worked locally in a batch
and pushed together; see the gate below.

0. [`dashboard-config.md`](./dashboard-config.md) — **in progress.** Full CLI parity in
   the dashboard through shared control modules, one name per entity. Slices 0 (broken
   controls), 1 (naming), 2 (tokens), 3 (upstreams), and 4 (policies and context), and 5 (nodes and egress) done; slice 6 next.
1. [`protocol-translation.md`](./protocol-translation.md) — after the dashboard phase.
   Anthropic ⇄ OpenAI translation so Claude Code runs on `opencode-free` /
   OpenAI-compatible upstreams and vice versa; slice 0 also fixes a client `x-api-key`
   leak to upstreams.
2. [`port-conflict.md`](./port-conflict.md) — after protocol translation; not before.
   Windows and WSL both default to 7410: fail fast on address-in-use (never fall back),
   and name the occupant when it is another ocproxy ("from WSL" / "from Windows").
3. [`tailscale.md`](./tailscale.md) — one follow-up: bind to the tailnet IP only. Still
   not doing (tailnet IPs change on re-auth; WSL2 NAT); revisit if asked.
4. [`console-ui.md`](./console-ui.md) — final console-UI pass after port-conflict (or in
   any batch gap): shared page headers, login-page restyle, light-mode and focus audit,
   status-chip vocabulary. Its three CLI fixes (pair port inheritance, `pair rotate`
   help text and bind notice) are small and can ride along with any batch. The core
   restyle merged 2026-12-29 (`b7544e9`); production serves the new UI after the next
   `cli:build` + `service restart`.
5. [`sweep.md`](./sweep.md) — **parallel-safe, can start immediately** and run alongside
   dashboard-config / protocol-translation / port-conflict. Route-by-route and
   page-by-page sweep of the whole dashboard contract: typed API layer, handler-level
   contract tests, and per-page intended-behavior fixes. Starts with the Tunnel page
   reproduction (frontend posts `action: "…"`; backend fails live despite static shapes
   matching). See its parallel-safety rules before touching shared files.
6. [`storage.md`](./storage.md) — centralized state storage: usage, audit, and inspector
   metadata move into one `bun:sqlite` database (`state/ocproxy.db`, WAL); config,
   secrets, logs, small state files, and inspector media bodies stay as files; config
   `storage.retention_days` caps growth for good. One-time auto-import with
   `.migrated` renames; backup gains a portable export. **Sequence after the current
   `protocol-translation` batch lands** (shared `packages/proxy` write hooks); slices 0–5
   each end green per the gate.

## Gate between pieces of work

Each slice ends with the full local CI clean: lint, knip, `madge:circular`, expgov,
typecheck, test, build, `bun scripts/smoke-artifact.ts`. The next slice does not start
while it is red. Slices are committed locally as they land and are not pushed one by one;
the work runs through the remaining dashboard-config slices and into protocol translation
without waiting on GitHub runners in between.

A push happens once per batch, at a natural stopping point (several slices done and
locally green, or the end of a phase). The batch is pushed only when the local CI is clean
on its head commit. The remote workflows for that push (ci, architecture, and Exports
when its paths changed) are then checked; a red runner is fixed before the next batch is
pushed.

## Done in the 2026-12-28 batch

| Phase | Receipt |
|-------|---------|
| [`tunnel.md`](./tunnel.md) — lifecycle, supervision, zone check, route preview | [`exposure-lifecycle`](../shipped/exposure-lifecycle.md), [`tunnel-hostname`](../shipped/tunnel-hostname.md) |
| [`dashboard-sessions.md`](./dashboard-sessions.md) — surfaces, remote TTL, unexpose and tunnel-switch revoke | [`exposure-lifecycle`](../shipped/exposure-lifecycle.md), [`tunnel-hostname`](../shipped/tunnel-hostname.md) |
| [`free-lane-gate.md`](./free-lane-gate.md) — gate 429 labelled, per-client `tools_mode`; cross-type fallback decided against | [`free-lane-gate`](../shipped/free-lane-gate.md) |
| [`backup.md`](./backup.md) — selectable backup/restore, sealed archives, Backup page | [`backup`](../shipped/backup.md) |

Phase docs stay here after they ship because the receipts link to them for decisions
and history.

## Deferred: architecture review (not planned yet)

The 2026-12-18 review prompt asked for a classified roadmap with one phase doc per
approved initiative. It was set aside for the exposure batch and has not been done. None
of these has been classified (already there / partial / gap / not recommended) yet; that
is the first step when the review is picked up.

| # | Initiative | Known state |
|---|------------|-------------|
| 1 | Provider ecosystem and upstream presets | Built-in registry exists ([`../shipped/upstreams-builtins.md`](../shipped/upstreams-builtins.md)); protocol translation widens which clients fit which upstreams |
| 2 | Routing and failover strategies | Same-type failover and egress walk exist; cross-wire failover is out of scope for protocol translation |
| 3 | Context management | Context budgeting exists ([`../shipped/context-upgrade-metrics.md`](../shipped/context-upgrade-metrics.md)) |
| 4 | Policy expressiveness and explainability | Typed policies and per-client `tools_mode` exist |
| 5 | Cost analytics and budgeting | Not reviewed |
| 6 | Provider health and diagnostics | Not reviewed |
| 7 | Observability and request tracing | Inspector traces and audit exist; not reviewed beyond that |
| 8 | Configuration backup and recovery | **Shipped** — [`backup.md`](./backup.md) |
| 9 | Notifications and alerts | Not reviewed |
| 10 | Extensible provider architecture | Not reviewed; no plugin system unless the review justifies one |
| 11 | SDK and developer integration | Not reviewed |
| 12 | Multi-instance management | Not reviewed; must not overlap the provider mesh |

Provider-first mesh design lives under [`../systems/provider-mesh.md`](../systems/provider-mesh.md); receipt [`../shipped/provider-mesh.md`](../shipped/provider-mesh.md).

Commit as each slice lands, behind the gate above. No release and no `v*` tags unless asked.
