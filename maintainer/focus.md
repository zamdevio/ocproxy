# Focus

**Contributor-only.** User docs live in [`../README.md`](../README.md).

## What is left

1. **Open phase:** [`phases/backup.md`](./phases/backup.md) — zip backup/restore (later). Thin `config export` stays redacted-only.
2. **Smoke-test before release** — nodes / gateway on-off / sessions / pair. See [`systems/nodes.md`](./systems/nodes.md).
3. A `v*` tag runs release (archives + npm). Version is `0.2.0`.

Recently landed (UI/policies wrap): shell light/dark + mobile icons, typed Policies, hyphen-free hex tokens, TanStack `usePageQuery` on Policies, topology lines + traffic caps, always-fresh web on `cli:build`.

Shipped receipts: [`shipped/README.md`](./shipped/README.md). Systems: [`systems/`](./systems/).

Service model: one persistent background service. `ocproxy service start` starts it once. `pair`, the dashboard, and the data plane use it while it runs. After a restart everything reconnects normally. The service is a detached process with a pid record, so the CLI stays cross-platform. `pair` mints links over the loopback control route `/api/pair/mint` without restarting the service. The node pool lives on the same service at `/gateway` (`gateway on|off`).

`opencode-free` is built in: always present in the registry and never removable, but it can be disabled. Its base URL, credential, session, and context window can be overridden. It exposes only free models.

## Parked

- npm trusted publishing is configured for `release.yml`. A direct `npm publish` still needs that action allowed on the trusted publisher. Until that is fixed, `@zamdevio/ocproxy@0.2.0` is on GitHub releases only; npm latest stays `0.1.0`.
- Docs Pages deploy still uses project name `ocproxy` in `apps/docs/package.json`; the live project is `theocproxy`. Redeploy when install/docs text should match main.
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
