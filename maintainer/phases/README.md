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

No proposed phase is open. All landed work has receipts in
[`../shipped/README.md`](../shipped/README.md): storage/usage, console tracks,
bind-coherence, non-chat passthrough, provider presets, session affinity,
access-tiers, onboarding, polish, request normalization, tailnet-IP-only bind,
and the deep-audit round. Remaining open material is the running backlog in
[`bugs.md`](./bugs.md) (no open defects; next free ID BUG-075) and
[`checklist.md`](./checklist.md) (cleanup, follow-up tweaks, and ideas; none
gate v0.6.0).

## Gate between pieces of work

Each slice ends with the full local CI clean: lint, knip, `madge:circular`, expgov,
typecheck, test, build, `bun scripts/smoke-artifact.ts`. The next slice does not start
while it is red. Slices are committed locally as they land and are not pushed one by one;
the work runs through the remaining console slices without waiting on GitHub runners in between.

A push happens once per batch, at a natural stopping point (several slices done and
locally green, or the end of a phase). The batch is pushed only when the local CI is clean
on its head commit. Remote workflows for that push (ci, architecture, and Exports
when its paths changed) are then checked; a red runner is fixed before the next batch is
pushed.

Before deploying docs for a release, rebuild/publish the generated demo assets:
`bun maintainer/demo/scripts/rebuild.ts --publish` (see
[`../systems/demo.md`](../systems/demo.md)). The screenshots and video carry the
current version and UI.

## Deferred: architecture review (not planned yet)

The 2026-12-18 review prompt asked for a classified roadmap with one phase doc per
approved initiative. It was set aside for the exposure batch and has not been done. None
of these has been classified (already there / partial / gap / not recommended) yet; that
is the first step when the review is picked up.

| # | Initiative | Known state |
|---|------------|-------------|
| 1 | Provider ecosystem and upstream presets | Built-in registry exists ([`../shipped/provider-presets.md`](../shipped/provider-presets.md), [`../shipped/upstreams-builtins.md`](../shipped/upstreams-builtins.md)); protocol translation exists ([`../shipped/protocol-translation.md`](../shipped/protocol-translation.md)) |
| 2 | Routing and failover strategies | Same-type failover and egress walk exist; cross-type failover is out of scope for protocol translation |
| 3 | Context management | Context budgeting exists ([`../shipped/context-upgrade-metrics.md`](../shipped/context-upgrade-metrics.md)) |
| 4 | Policy expressiveness and explainability | Typed policies and per-client `tools_mode` exist |
| 5 | Cost analytics and budgeting | Not reviewed |
| 6 | Provider health and diagnostics | Not reviewed |
| 7 | Observability and request tracing | Inspector traces and audit exist; not reviewed beyond that |
| 8 | Configuration backup and recovery | **Shipped** — [`../shipped/backup.md`](../shipped/backup.md) |
| — | Tailscale direct bind / polish / access tiers / onboarding | **Shipped** — [`../shipped/tailnet-bind.md`](../shipped/tailnet-bind.md), [`../shipped/polish.md`](../shipped/polish.md), [`../shipped/access-tiers.md`](../shipped/access-tiers.md), [`../shipped/onboarding.md`](../shipped/onboarding.md) |
| 9 | Notifications and alerts | Not reviewed |
| 10 | Extensible provider architecture | Not reviewed; no plugin system unless the review justifies one |
| 11 | SDK and developer integration | Not reviewed |
| 12 | Multi-instance management | Not reviewed; must not overlap the provider mesh |

Provider-first mesh design lives under [`../systems/provider-mesh.md`](../systems/provider-mesh.md); receipt in [`../shipped/nodes.md`](../shipped/nodes.md).

Commit as each slice lands, behind the gate above. No release and no `v*` tags unless asked.
