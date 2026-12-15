# Focus

**Contributor-only.** User docs live in [`../README.md`](../README.md).

## What is left

1. Public docs site: content and theme are in `apps/docs`. Deploy to Pages still needs Cloudflare credentials.
2. A `v*` tag runs the release workflow: version check, GitHub archives, and npm publish of `@zamdevio/ocproxy`.
3. Tag a release when a release is wanted. Version is still `0.1.0`. The npm package needs a trusted publisher for this repository and `release.yml`.

Shipped receipts are in [`shipped/README.md`](./shipped/README.md). Durable maps are in [`systems/`](./systems/).

Service model: one persistent background service. `ocproxy service start` starts it once. `pair`, the dashboard, and the data plane use it while it runs. After a restart everything reconnects normally. The service is a detached process with a pid record, so the CLI stays cross-platform. `pair` mints links over the loopback control route `/api/pair/mint` without restarting the service.

`opencode-free` is built in: always present in the registry and never removable, but it can be disabled. Its base URL, credential, session, and context window can be overridden. It exposes only free models.

## Parked

- npm publish uses trusted publishing from the release workflow. The package still needs that publisher configured on npm.
- Docs deploy needs Cloudflare credentials.

## Scratch

Scratch files under [`./temp/`](./temp/) are gitignored and disposable.

## Rules

1. Scratch work goes in [`./temp/`](./temp/).
2. On ship, add a receipt to [`./shipped/README.md`](./shipped/README.md) and fold durable notes into [`./systems/`](./systems/).
3. Never log secrets. `/health` exposes no state.
4. No `.sh` in the runtime path except `scripts/` installers.
5. pnpm owns the workspace; Bun runs, builds, and tests.
6. Export checks use [expgov](https://github.com/zamdevio/expgov).
