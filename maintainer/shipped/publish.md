# Docs site and package publish

- The public docs site is `apps/docs`, mirrored from `docs/` and `README.md`.
  `pnpm docs:build` writes `.vitepress/dist`. The site is deployed to
  `https://theocproxy.pages.dev`.
- `@zamdevio/ocproxy` is the published package. A `v*` tag runs
  `.github/workflows/release.yml`, which checks versions, builds GitHub
  archives, and publishes npm through trusted publishing.
- `pnpm versions:up` writes the next version. `pnpm publish:check` builds and
  inspects the tarball. Manual publish is `cd apps/cli && pnpm publish --access public`.
