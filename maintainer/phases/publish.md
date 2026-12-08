# Phase: publish

Prepare the CLI only for npm as **`@zamdevio/ocproxy`** (public). Keep
`@ocproxy/*` packages private and unbundled in the registry.

## Runtime

The published CLI is **Bun-only**: shebang `#!/usr/bin/env bun`, and `engines`
documents the Bun requirement. Users get the full package (free lane included)
in one runtime. The packages stay runtime-agnostic for other consumers, but the
CLI does not maintain a second Node path.

## Scope

- Rename `apps/cli` package to `@zamdevio/ocproxy`; keep bin name `ocproxy`.
- `apps/cli/scripts/build.ts` prebuilds the web app, bundles
  `@ocproxy/core`, `@ocproxy/proxy`, `@ocproxy/expose` and runtime deps into
  `dist/cli.js` via `bun build`, then copies `apps/web/dist` to `dist/web`.
- Published `package.json`:
  - `name`, `version`, `engines.bun`
  - `bin` → `dist/cli.js`
  - `files` → `["dist", "LICENSE", "README.md"]`
  - no workspace deps in `dependencies`
- `ocproxy ui` resolves `dist/web` next to the bundle via
  `fileURLToPath(import.meta.url)`, with a source-tree fallback in dev.
- `npm pack --dry-run` check plus `bun dist/cli.js --help` smoke.
- Do not publish. Leave ready for `npm publish --access public` with a 2FA OTP.

## Acceptance

- `npm pack --dry-run` lists only `dist/`, `LICENSE`, `README.md`.
- `bun dist/cli.js --help` works.
- No `@ocproxy/*` entry in published `dependencies`.
- `dist/web/index.html` is present and `ocproxy ui` serves it.
