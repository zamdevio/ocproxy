# Shipped: public surface polish

The public surface now matches what ships: README, docs site, installers,
demo, and package metadata.

- **Demo** — `scripts/demo/seed.ts` seeds a throwaway home with made-up tokens
  (`demo-laptop`, `worker-1`, `ci-bot`), UTC clock, and a local fake provider
  (`scripts/demo/fake-provider.ts`). `apps/docs/public/demo/demo.mp4` (65s,
  muted) and `poster.png` are rendered from seeded dashboard data; the home
  page plays it muted/looping with controls, a text caption, and a
  reduced-motion guard. `scripts/demo/README.md` documents re-recording and the
  privacy checklist.
- **README** — rewritten around the new-user path: demo, features, install
  (npm/source/release binary with read-first commands), quick start ending in
  a working `/v1/models` request, connect-client table, dashboard, guides,
  update/uninstall, troubleshooting, development, disclaimer, license.
  Badges trimmed to release/license/CI; all links are absolute so the npm
  package works.
- **Docs site** — added quick start, providers, and connect-client guides;
  protocol translation linked; sidebar lists every page; VitePress uses the
  console palette and `/ocproxy.svg` mark; PNG social preview (`og.png`);
  edit-on-GitHub links resolve to `docs/`; `llms.txt` and `llms-full.txt` are
  generated from `docs/` by `apps/docs/scripts/llms.mjs`; CI builds the docs
  site (dead links fail the build). Command-existence test added in
  `apps/cli/src/docs-commands.test.ts`.
- **Install scripts** — download-read-run everywhere; URLs point at release
  assets (`releases/latest/download/install.{sh,ps1}`); scripts document what
  they download/write/PATH; `--version`/`-Version` selects a release (release
  assets are stamped with their tag by the workflow); `--dry-run`/`-WhatIf`
  prints the plan without writing; release workflow attaches both scripts and
  includes them in `SHA256SUMS`; manual archive/checksum instructions added;
  `apps/cli/src/install-docs.test.ts` fails if pipe-to-shell or `main/scripts`
  install commands return.
- **Repo and package** — npm description/keywords refreshed; `CONTRIBUTING.md`,
  `SECURITY.md`, and issue forms added; one ocproxy mark across docs, dashboard
  favicon, and README.
- **Final scan fixes** — fixed during the last pass (IDs BUG-059–BUG-074 in the
  closed-defect table): remote capability enforcement (all reads/view, backup,
  failover, logs, sessions), onboarding remote bootstrap, provider concurrency
  leak on failed/empty streams, egress error flags, first-chunk read rejection
  failover, pairing exposure/QR/port handling, colon-containing model IDs,
  truncated-SSE memory/frame boundary, DST day bucketing, malformed cookie
  crash, SQLite migration race, and Node runtime SQLite import.
