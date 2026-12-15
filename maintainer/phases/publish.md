# Publish

The published package is `@zamdevio/ocproxy`. `@ocproxy/*` stays private and is bundled into the CLI.

A tag `v*` starts `.github/workflows/release.yml`.

1. `pnpm versions:verify` checks that every workspace version, `VERSION`, and the tag agree.
2. The workflow builds, tests, and packs the CLI.
3. GitHub release archives include the compiled binaries, `web/`, and `SHA256SUMS`.
   Release notes come from `scripts/release/notes.mjs`. `scripts/release/note.txt` is used only when its `version:` line matches the tag and its body is not already the previous release notes.
4. npm publish uses trusted publishing. Prerelease versions publish under the `beta` tag. An already published version is skipped.

`pnpm versions:up -- 0.1.1` writes the next version to the workspace packages and `packages/core/src/version.ts`.
`pnpm versions:sync` copies the root version to those files.

The packed package includes `dist/cli.js` and `dist/web`. Workspace packages are development dependencies, so the tarball does not depend on private packages.

Manual publish, after `pnpm login`:

```bash
pnpm publish:check
cd apps/cli && pnpm publish --access public
```

`pnpm publish:check` builds the package and checks the tarball. It does not publish.

Do not tag until a release is wanted.
