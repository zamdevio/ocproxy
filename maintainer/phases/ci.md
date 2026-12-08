# Phase: CI

Workflows live in `.github/workflows/`. Small, separately named jobs so one
failure does not hide another.

## `ci.yml`

- `quality` (Linux): lint, knip, madge.
- `check (<os>)`: matrix over Ubuntu, macOS, and Windows: typecheck, test,
  build. `fail-fast: false` so one OS does not hide another. The CLI and
  packages must work on all three; Windows uses the same pnpm/bun steps.

## `architecture.yml`

- `knip`: unused files, exports, dependencies.
- `madge`: circular imports over `packages/*/src` and `apps/cli/src`.

## `release.yml`

- On tags `v*`: build the CLI bundle, the web dist, compiled binaries
  (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `windows-x64`),
  checksums, and attach them to the GitHub release.
- npm publishing stays manual until the publish phase is signed off.

## Web assets in the pipeline

`ocproxy ui` must work for an installed user with no repo clone. Therefore the
CLI build copies `apps/web/dist` into the CLI artifact (for example
`dist/web/`) and the CLI resolves it next to the bundle at runtime. CI fails if
the web build is missing from the artifact.

## Setup contract

Every job runs `pnpm/action-setup` (version from `packageManager`), then
`oven-sh/setup-bun`, then `pnpm install --frozen-lockfile`. Jobs never call
`bun install` or `bun run <workspace script>`; use `pnpm`.

## Package builds

Each package has its own `build` and root alias (`core:build`, `proxy:build`,
`expose:build`) so a cloner can build one package. `pnpm build` builds all,
with `apps/cli` included; the CLI is the main product.

## Export governance

`@expgov/cli` guards the public surface of `packages/core`
(`expgov.config.ts`). A check job runs once the surface is baselined.

## Rules

- Pin actions to major versions.
- `paths-ignore` for `maintainer/**` and `**/*.md` where sensible.
- No secrets in workflow logs.
