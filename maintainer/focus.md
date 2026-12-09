# Focus

**Contributor-only.** User docs live in [`../README.md`](../README.md).

## Active phase

**Pairing and built-in upstreams.** Work the queue in order; no skipping ahead.

Service model (owner decision, 2026-12-09): one persistent background
service, opencode-style — `ocproxy service start` starts it once; `pair`,
the dashboard and the data plane use it while it runs; after a restart
everything reconnects normally. No systemd — the service is a detached
process with a pid record in the runtime dir, so the CLI stays
cross-platform. `pair` mints links over the loopback control route
`/api/pair/mint` without restarting the service.

Decision: `opencode-free` is built in. It is always present in the registry and
cannot be removed, but it can be disabled, and its base URL, credential,
session and context window can be overridden. "Built-in" is about presence,
not immutability.

| # | Phase | Doc | Status |
|---|-------|-----|--------|
| 1 | Runtime ports (Bun adapters, packages agnostic) | [`phases/runtime.md`](./phases/runtime.md) | **shipped** |
| 2 | Build + CLI skeleton (registry, help, completions) | [`phases/cli.md`](./phases/cli.md) | **shipped** |
| 3 | Config store + `config` command | [`phases/config-cli.md`](./phases/config-cli.md) | **shipped** (migrate/hot reload pending) |
| 4 | Auth: hashed tokens, expiry, admin login | [`phases/auth.md`](./phases/auth.md) | **shipped** (core; node-token hashing pending) |
| 5 | Data plane (fetch handler, limits, streaming) | [`phases/data-plane.md`](./phases/data-plane.md) | **shipped** |
| 6 | Policies + rules | [`phases/policies.md`](./phases/policies.md) | pending |
| 7 | Upstreams + routing + model discovery | [`phases/upstreams.md`](./phases/upstreams.md) | **shipped** (upstream CLI shipped; free-lane capture parked) |
| 8 | Free-tier lane (fingerprint, capture, egress) | [`phases/upstreams.md`](./phases/upstreams.md) | **shipped** (capture imports the CLI identity offline; body+header fingerprint matches the CLI) |
| 9 | Nodes + router + egress commands | [`phases/nodes.md`](./phases/nodes.md) | **shipped** (nodes CLI, gateway router, egress) |
| 10 | Expose: cloudflared tunnels + tailscale | [`phases/expose.md`](./phases/expose.md) | **shipped** |
| 11 | Usage + observability | [`phases/usage.md`](./phases/usage.md) | **shipped** (counters, CLI; metrics pending) |
| 12 | Context management (optional) | [`phases/context.md`](./phases/context.md) | **shipped** (estimator, budget, 4 strategies, CLI) |
| 13 | Web dashboard | [`phases/web.md`](./phases/web.md) | **partial** (W1 theme, clients + nodes CRUD, overview, config, logs, usage, service controls; W2/W3 and more pages pending) |
| 14 | Testing hardening | [`phases/testing.md`](./phases/testing.md) | ongoing |
| 15 | Install, doctor, service, upgrade | [`phases/install.md`](./phases/install.md) | **shipped** (install guide, doctor, cross-platform service, upgrade check; systemd removed) |
| 16 | CI + releases | [`phases/ci.md`](./phases/ci.md) | pending |
| 17 | npm publish | [`phases/publish.md`](./phases/publish.md) | **ready** (pack check passes; not published) |
| 18 | Public docs site (VitePress, Pages) | [`phases/docs.md`](./phases/docs.md) | pending |

## Working mode

Agents work the queue end to end. Do not stop to announce the next slot or ask
for a "go": finish a slice, run the checks, commit, push, and continue with the
next item in order. Stop only when:

1. a decision is genuinely ambiguous or changes product behaviour,
2. an item is listed under **Parked** below,
3. a check fails in a way that needs a human call,
4. the queue is empty.

Every slice ends green: `pnpm lint`, `pnpm knip`, `pnpm madge:circular`,
`pnpm typecheck`, `pnpm test`, `pnpm build`, then a conventional commit.

## Parked (needs collaboration or a later pass)

- Remaining dashboard CRUD: clients, upstreams, policies, tunnels.
- `config migrate`, hot reload.
- npm publish (package is prepared and passes `npm pack --dry-run`).

## Reference snapshots (disposable)

Legacy snapshots may exist under [`./temp/legacy/opencode-free`](./temp/legacy/opencode-free)
and [`./temp/legacy/ocproxy`](./temp/legacy/ocproxy). They are gitignored and disposable;
delete them once the corresponding phase ships. If they are missing, rely on the behavior
specs in [`./systems/`](./systems/) instead.

## Rules

1. One phase per change; update the table above.
2. Scratch work goes in [`./temp/`](./temp/) (gitignored).
3. On ship, add a receipt to [`./shipped/README.md`](./shipped/README.md)
   and fold durable notes into [`./systems/`](./systems/).
4. Never log secrets. `/health` exposes no state.
5. No `.sh` in the runtime path except `scripts/` installers.
6. pnpm owns the workspace; Bun runs, builds, and tests.
