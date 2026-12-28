# Phases

Open work only. Shipped receipts live in [`../shipped/README.md`](../shipped/README.md). Durable maps under [`../systems/`](../systems/).

## Open

Work order (agreed 2026-12-28): finish dashboard-config slice by slice, then protocol
translation, then port-conflict. One piece at a time; see the gate below.

0. [`dashboard-config.md`](./dashboard-config.md) — **in progress.** Full CLI parity in
   the dashboard through shared control modules, one name per entity. Slices 0 (broken
   controls), 1 (naming), and 2 (tokens) shipped; slice 3 (upstreams) next.
1. [`protocol-translation.md`](./protocol-translation.md) — after the dashboard phase.
   Anthropic ⇄ OpenAI translation so Claude Code runs on `opencode-free` /
   OpenAI-compatible upstreams and vice versa; slice 0 also fixes a client `x-api-key`
   leak to upstreams.
2. [`port-conflict.md`](./port-conflict.md) — after protocol translation; not before.
   Windows and WSL both default to 7410: fail fast on address-in-use (never fall back),
   and name the occupant when it is another ocproxy ("from WSL" / "from Windows").
3. [`tailscale.md`](./tailscale.md) — one follow-up: bind to the tailnet IP only. Still
   not doing (tailnet IPs change on re-auth; WSL2 NAT); revisit if asked.

## Gate between pieces of work

Every commit that is pushed passes the full local CI first: lint, knip,
`madge:circular`, expgov, typecheck, test, build, `bun scripts/smoke-artifact.ts`. After
the push, the remote workflows for that commit (ci, architecture, and Exports when its
paths changed) must finish green. The next slice or task does not start while any of them
is red or still running.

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
