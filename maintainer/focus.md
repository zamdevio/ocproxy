# Focus

**Contributor-only.** User docs live in [`../README.md`](../README.md).

## What is left

1. **Open phases:** none. Landed work lives in [`shipped/README.md`](./shipped/README.md); open defects in [`phases/bugs.md`](./phases/bugs.md) (none open; next free BUG-075); [`phases/checklist.md`](./phases/checklist.md) has no unchecked items.
2. **v0.6.0 is released** — tag `7fe1fcf`; GitHub release with binaries/installers and emoji section notes, npm publish workflow green, docs deployed to `https://theocproxy.pages.dev/`. Main CI green on Linux/macOS/Windows; gate green locally (946 tests). Manual checkout is recorded in `shipped/tweaks.md`; the latest UI/behavior change list is in `temp/ui.md`.
3. A `v*` tag runs release (archives + npm). Keep package versions aligned with `pnpm versions:up` / `versions:verify` — do not hard-code the current version here.

Recently landed: v0.6 checklist completion (legacy aliases/protocol cleanup, session_mode schema 9, provider probe UX, provider picker for node tokens, CSRF cache, Failover copy, direct Anthropic IR decode + field mappings, web client/routing tests). Earlier: tailnet-IP bind, access tiers/onboarding, polish, deep audit, provider presets, contract sweep, bind-coherence, non-chat passthrough.

Shipped receipts: [`shipped/README.md`](./shipped/README.md). Systems: [`systems/`](./systems/). Direct tailnet-IP bind receipt: [`shipped/tailnet-bind.md`](./shipped/tailnet-bind.md).

Service model: one persistent background service. `ocproxy service start` starts it once. `pair`, the dashboard, and the data plane use it while it runs. After a restart everything reconnects normally. The service is a detached process with a pid record, so the CLI stays cross-platform. `pair` mints links over the loopback control route `/api/pair/mint` without restarting the service. Registered nodes are backends behind `/v1` (provider-first mesh).

`opencode-free` is built in: always present in the registry and never removable, but it can be disabled. Its base URL, credential, session, and context window can be overridden. It exposes only free models.

## Parked

- npm trusted publishing is configured for `release.yml`. Prefer the release workflow over a manual `npm publish`; check GitHub Releases and npm for what is actually published.
- Docs Pages deploys to `theocproxy` with `pnpm --filter @ocproxy/docs deploy`. Redeploy when install/docs text should match main.

## Scratch

Scratch files under [`./temp/`](./temp/) are gitignored and disposable.

## Rules

1. Scratch work goes in [`./temp/`](./temp/).
2. On ship, add a receipt to [`./shipped/README.md`](./shipped/README.md) and fold durable notes into [`./systems/`](./systems/).
3. Never log secrets. `/health` exposes no state.
4. No `.sh` in the runtime path except `scripts/` installers.
5. pnpm owns the workspace; Bun runs, builds, and tests.
6. Export checks use [expgov](https://github.com/zamdevio/expgov).
