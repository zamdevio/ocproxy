# Focus

**Contributor-only.** User docs live in [`../README.md`](../README.md).

## What is left

Ordered; the queue lives in [`phases/queue.md`](./phases/queue.md).

1. Public docs site: finish content, deploy to Pages (needs credentials).
2. npm publish (parked: owner credentials).

Everything else in the phase table below is shipped; receipts are in
[`shipped/README.md`](./shipped/README.md).

Service model (owner decision, 2026-12-09): one persistent background
service, opencode-style — `ocproxy service start` starts it once; `pair`,
the dashboard and the data plane use it while it runs; after a restart
everything reconnects normally. No systemd — the service is a detached
process with a pid record in the runtime dir, so the CLI stays
cross-platform. `pair` mints links over the loopback control route
`/api/pair/mint` without restarting the service.

`opencode-free` is built in: always present in the registry and never
removable, but it can be disabled, and its base URL, credential, session and
context window can be overridden. "Built-in" is about presence, not
immutability. It exposes only genuinely free models.

## Phases

| # | Phase | Doc | Status |
|---|-------|-----|--------|
| 1 | Runtime ports (Bun adapters, packages agnostic) | [`phases/runtime.md`](./phases/runtime.md) | **shipped** |
| 2 | Build + CLI skeleton (registry, help, completions) | [`phases/cli.md`](./phases/cli.md) | **shipped** |
| 3 | Config store + `config` command | [`phases/config-cli.md`](./phases/config-cli.md) | **shipped** (migrations, hot reload) |
| 4 | Auth: hashed tokens, expiry, admin login | [`phases/auth.md`](./phases/auth.md) | **shipped** |
| 5 | Data plane (fetch handler, limits, streaming) | [`phases/data-plane.md`](./phases/data-plane.md) | **shipped** |
| 6 | Policies + rules | [`phases/policies.md`](./phases/policies.md) | **shipped** (client/upstream policy, ordered rules, CLI + dashboard) |
| 7 | Upstreams + routing + model discovery | [`phases/upstreams.md`](./phases/upstreams.md) | **shipped** |
| 8 | Free-tier lane (fingerprint, capture, egress) | [`phases/upstreams.md`](./phases/upstreams.md) | **shipped** (CLI-identical body+header fingerprint, free models only) |
| 9 | Nodes + router + egress commands | [`phases/nodes.md`](./phases/nodes.md) | **shipped** |
| 10 | Expose: cloudflared tunnels + tailscale | [`phases/expose.md`](./phases/expose.md) | **shipped** |
| 11 | Usage + observability | [`phases/usage.md`](./phases/usage.md) | **shipped** (counters, CLI, `/metrics`) |
| 12 | Context management (optional) | [`phases/context.md`](./phases/context.md) | **shipped** (estimator, budget, 4 strategies, CLI + dashboard) |
| 13 | Web dashboard | [`phases/web.md`](./phases/web.md) | **shipped** (W1–W7: shell, primitives, all pages, auth UX, polish, serving) |
| 14 | Testing hardening | [`phases/testing.md`](./phases/testing.md) | ongoing (integration harness + help snapshots in place) |
| 15 | Install, doctor, service, upgrade | [`phases/install.md`](./phases/install.md) | **shipped** (cross-platform service, no systemd) |
| 16 | CI + releases | [`phases/ci.md`](./phases/ci.md) | **shipped** (ci on 3 OSes, architecture, release archives) |
| 17 | npm publish | [`phases/publish.md`](./phases/publish.md) | **ready** (pack check passes; not published) |
| 18 | Public docs site (VitePress, Pages) | [`phases/docs.md`](./phases/docs.md) | **partial**: `apps/docs` scaffolded and building; deploy needs Cloudflare credentials |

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

## Mapped backlog (known gaps, 2026-12-10)

Found by sweeping code and phase docs for planned/partial items. Actionable
ones are slices in [`phases/queue.md`](./phases/queue.md).

- **Config permission refusal**: `phases/auth.md` promises the CLI refuses a
  group/world-readable config with a fix hint; it is not implemented.
- **Dashboard session revocation**: sessions live in memory and only die with
  the service; no list/revoke API (`auth.md` lists it as pending).
- **HTTPS-aware cookie**: `Secure` is set from `x-forwarded-proto`, which any
  caller can claim; only trust it behind a verified tunnel surface.
- **Public docs site** (phase 18, VitePress → Pages).
- **npm publish** (parked: owner credentials).
- **`expose` command redundancy**: the stored mode is never read (`pair`
  decides from `--remote`); recommendation is to drop the command, the
  config field and the dashboard page. The `@ocproxy/expose` package is gone
  (merged into `packages/core/src/expose`). Awaiting the owner's call.
- By design, not a gap: node tokens stay plaintext in `0600` `nodes.json`
  (the gateway must present them to nodes; documented in `auth.md`).

## Parked (needs collaboration or a later pass)

- npm publish (needs the owner's npm credentials; the package is prepared).
- Removing the `expose` command surface (awaiting the owner's call).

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
