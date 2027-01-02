# Contributing to ocproxy

Thanks for helping improve ocproxy. This repository is a pnpm workspace with
Bun as the runtime:

- `packages/core` — config schema and migrations, paths, runtime ports, tokens
- `packages/proxy` — request handling, provider adapters, protocol translation
- `apps/cli` — CLI commands, background service, dashboard API
- `apps/web` — Vite + React dashboard
- `apps/docs` — documentation site built from `docs/`

## Setup

Requires Bun 1.1+ and pnpm.

```bash
pnpm install
pnpm dev
```

## Checks before opening a pull request

Run the full local gate:

```bash
pnpm exec biome check .
pnpm knip
pnpm madge:circular
pnpm expgov
pnpm typecheck
pnpm test
pnpm build
bun scripts/smoke-artifact.ts
pnpm docs:build
```

Use isolated state for manual experiments: set `OCPROXY_HOME` (or the XDG
directories) to a throwaway `/tmp` directory and a non-default port. Do not
stop or restart a production service except with `ocproxy service restart`
after a successful build.

## Conventions

- Keep runtime-agnostic code in `packages/core` behind the runtime ports.
- User-facing copy says **provider**, not "upstream" (`apps/cli/src/dashboard-naming.test.ts`
  enforces this in the dashboard).
- Update `docs/` with user-visible changes and add a receipt under
  `maintainer/shipped/` for completed phase work.
- Use conventional commit messages (`feat:`, `fix:`, `docs:`, `test:`,
  `refactor:`, `chore:`).
- Never commit secrets, `data/`, `maintainer/temp/`, or `node_modules/`.

## Reporting bugs and security issues

Use the GitHub issue templates for bugs and feature requests. Report security
issues privately through GitHub Security Advisories; see [SECURITY.md](./SECURITY.md).
