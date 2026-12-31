# Focus

**Contributor-only.** User docs live in [`../README.md`](../README.md).

## What is left

1. **Open phases:** locked order in [`phases/README.md`](./phases/README.md). Lows 041, 044, 054 are still open. Next up: [`phases/session-affinity.md`](./phases/session-affinity.md) (**active**), then polish, access tiers, onboarding. Presets landed (receipt `shipped/provider-presets.md`). Lows 041, 044, 054 ride with Overview / inspector work.
   Decisions and small changes: [`phases/checklist.md`](./phases/checklist.md).
2. **Smoke-test before release** — nodes / mesh catalog / sessions / pair. See [`systems/nodes.md`](./systems/nodes.md).
3. A `v*` tag runs release (archives + npm). Keep package versions aligned with `pnpm versions:up` / `versions:verify` — do not hard-code the current version here.

Recently landed: provider presets (registry + schema 7 + CLI/gallery), contract sweep (20 dispatch-level tests), bind-coherence (bind authority + upgrade hardening), non-chat passthrough (chat-only translation gate). Earlier (UI/policies wrap): shell light/dark + mobile icons, typed Policies, hyphen-free hex tokens, TanStack `usePageQuery` on Policies, topology lines + traffic caps, always-fresh web on `cli:build`.

Shipped receipts: [`shipped/README.md`](./shipped/README.md). Systems: [`systems/`](./systems/).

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
