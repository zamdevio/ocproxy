# Shipped

Receipts for completed phases. Add one per phase.

## Runtime ports + CLI skeleton

- `packages/core/src/runtime`: contracts, Bun and Node adapters (fs, path,
  system, network, process, server), factory, guards, subpath exports.
- `packages/proxy`: Fetch-API handler over the runtime bundle; Bun and Node
  server ports; SSE passthrough with release-on-cancel.
- `apps/cli`: command registry with generated help (`help <cmd> <subcmd>`,
  `-h`/`--help` everywhere) and bash/zsh/fish completions; working commands:
  start, version, doctor, config path/validate/list, expose status, tailscale
  status/ip, nodes list/add/rm/enable/disable/probe/wake/status/rotate/set, ui.
- `apps/cli/scripts/build.ts`: prebuilds the dashboard when missing, bundles
  the CLI, copies web assets to `dist/web`.
- Verified: typecheck, lint, knip, madge, test, build, `/health`, 401 without a
  token, upstream passthrough with a token, dashboard served from `dist/web`.
