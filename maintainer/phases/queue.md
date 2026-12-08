# Queue

## Current slot

Plans and docs. No feature code until the plan set is committed and clean.

## Ordered

1. Lock the plan set and keep history as one start commit
2. Runtime ports: `packages/core/src/runtime` with the Bun adapter
3. Data plane + auth: tokens (hashed), limits, streaming, logging, lightweight rules
4. Policies: token expiry, rules, per-model limits
5. Upstreams: all adapters, routing, model discovery
6. Free-tier lane: fingerprint, capture, egress, selftest
7. Context: estimator, budget guard, trimming strategies (optional, after the core)
8. CLI: full command set, output modes, report style
9. Nodes: registry, probing, wake, router with user knobs
10. Expose: cloudflared tunnels + tailscale
11. Web: interactive dashboard
12. Usage, config command, install/doctor/service
13. CI: architecture, checks, releases
14. Publish: npm packaging for `@zamdevio/ocproxy`

## Exact next step

Commit the plan set, then start the runtime ports.
