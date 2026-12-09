# Phase: docs

A public documentation site at `https://theocproxy.pages.dev` (Cloudflare
Pages), built with VitePress from an `apps/docs/` workspace app. The repo stays
the source of truth: `docs/*` is mirrored into the site, never hand-copied.
Model: `~/Tools/expgov` and `~/Tools/nodehunter` (`apps/docs` + sync script +
`.vitepress` config + `wrangler pages deploy`).

## Shape (mirrors expgov)

```
apps/docs/
  index.md            site home (hand-written)
  content/            synced from repo docs/ (generated, gitignored)
  scripts/sync.js     docs/* -> content/*, README.md -> index.md, link fixups
  scripts/dev.mjs     sync + vitepress dev with watch
  .vitepress/config.mts  sidebar, nav, local search, cleanUrls, SEO head
  package.json        @ocproxy/docs (private); dev/build/deploy scripts
```

- `pnpm docs:build` = sync + `vitepress build`; output `.vitepress/dist`.
- `pnpm docs:deploy` = build + `wrangler pages deploy --project-name=theocproxy`.
- Cloudflare Pages project `theocproxy` already exists; deploys are wrangler
  direct (no git integration), same as expgov.
- VitePress is the only new dependency, isolated to `apps/docs`; it must not
  leak into packages. knip ignores the sync scripts.

## docs/ refactor (prepare the sources)

`docs/` currently holds only `endpoints.md`. To be mirror-ready it needs:

- `docs/index.md` — product overview: what ocproxy is, quick start, three
  servers diagram (proxy / gateway / dashboard).
- `docs/install.md` — install, doctor, service, upgrade (fold from
  maintainer/systems + shipped receipts).
- `docs/configuration.md` — config reference generated from the zod schema
  (single source: schema -> table -> also used by `config list` docs).
- `docs/cli.md` — command tree + output contract (moved from
  `maintainer/phases/cli.md`, which is contributor-only).
- `docs/endpoints.md` — keep, extend with dashboard API + SSE.
- `docs/guides/*.md` — pairing a client, tokens and policies, exposing
  (tailscale/cloudflared), the free-lane disclaimer, nodes/egress.
- Contributor material stays in `maintainer/`; only user-facing docs mirror.

## Rules

1. `docs/*` is markdown source with relative links only; no repo-absolute
   paths, no `maintainer/` links from mirrored files.
2. The sync script rewrites `README.md` targets and escapes `{{...}}` /
   `${...}` for Vue template safety (same as expgov `sync.js`).
3. Sidebar is one hand-maintained list in `sidebar.ts`; dead-link check runs
   in `vitepress build` (no `ignoreDeadLinks` once the mirror is complete).
4. Deploy is manual for now (`pnpm docs:deploy`); CI gate comes with P10.

## Slices

- **D1**: apps/docs skeleton, sync script, config, deploy working; mirror
  `docs/endpoints.md` only.
- **D2**: docs/ refactor (index, install, configuration, cli, guides).
- **D3**: deploy gate in CI (P10).

Status: not started; work after the pairing and built-in-upstream queues.
