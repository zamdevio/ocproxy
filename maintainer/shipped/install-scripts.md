# Shipped: install scripts

Installed: README rewritten around new-user path (download-then-read-run, no pipe-to-shell),
`apps/docs/content/install.md` updated with the same pattern, `package.json` description
and keywords added.

- CLI `pnpm exec biome check` and `bun tsc --noEmit` pass.
- No public doc tells users to pipe a script into a shell.
- Docs site builds and passes link checks in CI.
