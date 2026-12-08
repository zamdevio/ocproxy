# Phase: CI

Workflows live in `.github/workflows/`. Small, separately named jobs so one
failure does not hide another.

## `ci.yml`

- `scope`: docs-only changes skip product jobs.
- `typecheck`: workspace typecheck.
- `test`: `bun test` across packages.
- `build`: CLI bundle **and** the web build, because the CLI ships the web dist.

## `architecture.yml`

- `knip`: unused files, exports, dependencies.
- `madge`: circular imports over `packages/*/src` and `apps/cli/src`.

## `release.yml`

- On tags `v*`: build the CLI bundle, the web dist, compiled binaries
  (`linux-x64`, `linux-arm64`), checksums, and attach them to the GitHub release.
- npm publishing stays manual until the publish phase is signed off.

## Web assets in the pipeline

`ocproxy ui` must work for an installed user with no repo clone. Therefore the
CLI build copies `apps/web/dist` into the CLI artifact (for example
`dist/web/`) and the CLI resolves it next to the bundle at runtime. CI fails if
the web build is missing from the artifact.

## Rules

- Pin actions to major versions.
- `paths-ignore` for `maintainer/**` and `**/*.md` where sensible.
- No secrets in workflow logs.
