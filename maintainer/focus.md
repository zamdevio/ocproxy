# Focus

**Contributor-only.** User docs live in [`../README.md`](../README.md).

## What is left

1. **Open phases:** index in [`phases/README.md`](./phases/README.md) — dashboard configuration management (in progress), then port-conflict, then the console-UI final pass. **Proposed:** provider presets ([`phases/provider-presets.md`](./phases/provider-presets.md)) defines the generic wire / curated preset / dedicated handler boundary, with OpenCode Go session affinity ([`phases/session-affinity.md`](./phases/session-affinity.md)) as its follow-up; non-chat pass-through ([`phases/non-chat-passthrough.md`](./phases/non-chat-passthrough.md)) and centralized state storage ([`phases/storage.md`](./phases/storage.md)) also queued. **Parallel track:** the route & page sweep ([`phases/sweep.md`](./phases/sweep.md)) can run alongside any of them — typed API contract, handler-level contract tests, and per-page fixes; it starts with the Tunnel page reproduction. **Queued after protocol translation:** centralized state storage ([`phases/storage.md`](./phases/storage.md)) — `bun:sqlite` for usage/audit/inspector metadata, retention caps, JSON for config/secrets and files for media/logs. Each slice ends with the full local CI clean; slices are pushed in batches, only when green, and the remote workflows are checked after each push. The 2026-12-28 batch (tunnel, dashboard sessions, free-lane gate, backup) shipped; the architecture-review roadmap is deferred and listed there. The console-style dashboard restyle merged on 2026-12-29 (`b7544e9`); production serves the new UI after the next `cli:build` + `service restart`.
2. **Smoke-test before release** — nodes / mesh catalog / sessions / pair. See [`systems/nodes.md`](./systems/nodes.md).
3. A `v*` tag runs release (archives + npm). Keep package versions aligned with `pnpm versions:up` / `versions:verify` — do not hard-code the current version here.

Recently landed (UI/policies wrap): shell light/dark + mobile icons, typed Policies, hyphen-free hex tokens, TanStack `usePageQuery` on Policies, topology lines + traffic caps, always-fresh web on `cli:build`.

Shipped receipts: [`shipped/README.md`](./shipped/README.md). Systems: [`systems/`](./systems/).

Service model: one persistent background service. `ocproxy service start` starts it once. `pair`, the dashboard, and the data plane use it while it runs. After a restart everything reconnects normally. The service is a detached process with a pid record, so the CLI stays cross-platform. `pair` mints links over the loopback control route `/api/pair/mint` without restarting the service. Registered nodes are backends behind `/v1` (provider-first mesh).

`opencode-free` is built in: always present in the registry and never removable, but it can be disabled. Its base URL, credential, session, and context window can be overridden. It exposes only free models.

## Parked

- npm trusted publishing is configured for `release.yml`. Prefer the release workflow over a manual `npm publish`; check GitHub Releases and npm for what is actually published.
- Docs Pages deploy still uses project name `ocproxy` in `apps/docs/package.json`; the live project is `theocproxy`. Redeploy when install/docs text should match main.

## Scratch

Scratch files under [`./temp/`](./temp/) are gitignored and disposable.

## Rules

1. Scratch work goes in [`./temp/`](./temp/).
2. On ship, add a receipt to [`./shipped/README.md`](./shipped/README.md) and fold durable notes into [`./systems/`](./systems/).
3. Never log secrets. `/health` exposes no state.
4. No `.sh` in the runtime path except `scripts/` installers.
5. pnpm owns the workspace; Bun runs, builds, and tests.
6. Export checks use [expgov](https://github.com/zamdevio/expgov).
