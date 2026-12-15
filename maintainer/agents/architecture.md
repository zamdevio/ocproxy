# Architecture

## Runtime and tooling

- **pnpm** owns the workspace: install, filtering, lockfile (`pnpm-lock.yaml`),
  and the `packageManager` pin. There is exactly one lockfile.
- **Bun** is the runtime, bundler, and test runner for now: `bun run`,
  `bun build`, `bun test`. Never run `bun install` here.
- Node support comes later through the runtime ports, not by rewriting packages.

## Runtime-agnostic packages

Every package that touches the outside world goes through ports, so another
runtime only has to supply adapters:

```
packages/core/src/runtime/
  contracts/   port types: fs, path, system, network, server
  bun/         Bun adapters (first)
  node/        Node adapters (later)
  factory/     createRuntimeAdapters(kind)
  guards/      runtime validation of a port bundle
  exports/     per-runtime entry points, so `node:*`/`bun:*` never leak into
               the universal entry
```

Rules:

- Package code imports ports, never `node:*` or `bun:*` directly.
- `packages/core/src/index.ts` stays universal. Runtime-specific entry points
  live under `runtime/exports/*`.
- Bun is the only adapter for now. Node is added later without touching call
  sites.
- The HTTP server is a port too: `Bun.serve` now, `node:http` later.

## Layout

| Path | Role |
|------|------|
| `apps/cli` | User commands and the unified server |
| `apps/docs` | Public docs site |
| `apps/web` | Dashboard |
| `packages/core` | Config, paths, runtime ports, CORS, and exposure adapters |
| `packages/proxy` | Data plane and upstream adapters |
| `docs` | User documentation mirrored into the docs site |
| `maintainer` | Contributor notes |
| `scripts` | Installers |
| `assets` | Branding |

## Packages

| Package | Name | Role |
|---------|------|------|
| `apps/cli` | `@zamdevio/ocproxy` | Published CLI, bin `ocproxy`. Composition root only. |
| `apps/web` | `@ocproxy/web` | Vite + React + TS dashboard, private |
| `packages/core` | `@ocproxy/core` | Config, paths, logger, errors, runtime ports, reachability providers (`src/expose`: cloudflared, tailscale, failure classification) |
| `packages/proxy` | `@ocproxy/proxy` | HTTP data plane and upstream adapters |

`@ocproxy/*` stays private and unbundled in the registry. The CLI bundles them
into `dist/cli.js`.

## SDK shape

This is not a published library. It is SDK-shaped for cloning: a developer can
check out the repo, run `pnpm build`, and use the packages directly. `apps/cli`
is a thin consumer, not an orchestrator: it parses arguments, calls packages,
and formats output. Business logic lives in packages.

## Build commands

- `pnpm dev` runs the CLI from source (main product).
- `pnpm build` builds every workspace project, CLI included.
- `pnpm core:build`, `proxy:build`, and `cli:build` build one package.
  [expgov](https://github.com/zamdevio/expgov) checks the public surface of
  `packages/core`.
- `pnpm docs:dev` and `pnpm docs:build` run the documentation site.

## Product rules

- Upstream API keys never leave this machine.
- Clients authenticate with named tokens; the proxy rewrites auth.
- `/health` returns only `{"ok":true}`.
- No secrets in logs.
- The free-tier lane is second-class: disclaimed, opt-in, never a default.
