# Phase: publish

Prepare the CLI only for npm as **`@zamdevio/ocproxy`** (public). Keep
`@ocproxy/*` packages private and unbundled in the registry.

## Scope

- Rename `apps/cli` package to `@zamdevio/ocproxy`; keep bin name `ocproxy`.
- Make the CLI self-contained: bundle `@ocproxy/core`, `@ocproxy/proxy`,
  `@ocproxy/expose`, and other runtime deps into `dist/cli.js` via
  `bun build`. Do not ship workspace deps as npm dependencies.
- Published `package.json`:
  - `name`, `version`
  - `bin` → `dist/cli.js`
  - `files` → `["dist", "LICENSE", "README.md"]` (the web dist lives under `dist/web`)
  - remove unpublishable workspace deps from `dependencies`
- Ensure web UI assets resolve in the published package: copy `apps/web/dist`
  to `dist/web` at build time, resolve via `fileURLToPath(import.meta.url)`, and
  print a clear message if missing.
- Add a clean build + pack check (`npm pack --dry-run`) and a local smoke test
  (`node dist/cli.js --help`, `npx .`).
- Do not publish. Leave it ready for `npm publish --access public` with a 2FA OTP.

## Open decision

Published CLI runtime target:

- **Node-compatible core** (recommended): the CLI runs under Node via `npx`,
  using only runtime ports with the Node adapter. The free-tier lane detects
  Bun and refuses with a clear message on Node, since it depends on Bun's TLS
  fingerprint.
- **Bun-only**: simpler for the free lane, but `npx` users need Bun installed
  and the shebang must be `#!/usr/bin/env bun`.

## Acceptance

- `npm pack --dry-run` lists only `dist/`, `LICENSE`, `README.md`.
- `node dist/cli.js --help` works on the Node-compatible path.
- `npx .` resolves the local package.
- No `@ocproxy/*` entry appears in published `dependencies`.
- `dist/web/index.html` is present and `ocproxy ui` serves it.
