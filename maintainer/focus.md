# Focus

**Contributor-only.** User docs live in [`../README.md`](../README.md).

## What is left

1. **Open phases:** nodes / gateway / egress / sessions / SEO / one-port merge — start at [`phases/README.md`](./phases/README.md) and [`phases/nodes-gateway.md`](./phases/nodes-gateway.md). Execute Phase 1 → 5. Do not re-litigate locked decisions.
2. A `v*` tag runs the release workflow: version check, GitHub archives, and npm publish of `@zamdevio/ocproxy`.
3. Tag a release when a release is wanted. Version is `0.2.0`.

Shipped receipts are in [`shipped/README.md`](./shipped/README.md). Durable maps are in [`systems/`](./systems/) (including [`systems/nodes.md`](./systems/nodes.md)).

Service model: one persistent background service. `ocproxy service start` starts it once. `pair`, the dashboard, and the data plane use it while it runs. After a restart everything reconnects normally. The service is a detached process with a pid record, so the CLI stays cross-platform. `pair` mints links over the loopback control route `/api/pair/mint` without restarting the service. After Phase 5 the node pool lives on the same service at `/gateway` (today a separate process may still use 7412 until that phase ships).

`opencode-free` is built in: always present in the registry and never removable, but it can be disabled. Its base URL, credential, session, and context window can be overridden. It exposes only free models.

## Parked

- npm trusted publishing is configured for `release.yml`. A direct `npm publish` still needs that action allowed on the trusted publisher. Until that is fixed, `@zamdevio/ocproxy@0.2.0` is on GitHub releases only; npm latest stays `0.1.0`.
- Docs Pages deploy still uses project name `ocproxy` in `apps/docs/package.json`; the live project is `theocproxy`. Redeploy when install/docs text should match main (Phase 4 also fixes this).
- The doctor path-dir fix lives in `apps/cli`. Release/tag when binary and npm installs should pick it up.

## Scratch

Scratch files under [`./temp/`](./temp/) are gitignored and disposable.

## Rules

1. Scratch work goes in [`./temp/`](./temp/).
2. On ship, add a receipt to [`./shipped/README.md`](./shipped/README.md) and fold durable notes into [`./systems/`](./systems/).
3. Never log secrets. `/health` exposes no state.
4. No `.sh` in the runtime path except `scripts/` installers.
5. pnpm owns the workspace; Bun runs, builds, and tests.
6. Export checks use [expgov](https://github.com/zamdevio/expgov).
