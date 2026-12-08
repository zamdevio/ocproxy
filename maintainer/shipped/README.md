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

## Paths, config store, services, policy, cross-platform CI

- Cross-platform path set: config/data/state/cache/logs/runtime for Linux XDG,
  macOS Library dirs, and Windows AppData, with `OCPROXY_HOME` and per-dir env
  overrides. Tests cover all three platforms.
- `createConfigStore`: zod-validated, atomic `tmp` + rename, `0600`, pid lock
  with stale-lock recovery. CLI `config path|paths|list|get|set|unset|validate|export`.
- Background services: `start` detaches by default and is idempotent (prints the
  running instance instead of starting another), `-fg/--foreground` attaches,
  `status`, `stop`, `restart`, `logs [--follow]`, `ui start|status|stop`.
  Ports default to 7410 (proxy) and 7411 (dashboard), with the next free port
  chosen automatically.
- `policy client|upstream|rule` edits config through the store; rules are
  enforced in the proxy (deny, rpm, max output tokens).
- `doctor` reports platform, paths, config, services, ports, and optional
  binaries, with `--fix` to create missing dirs.
- Cross-platform CI matrix (Ubuntu, macOS, Windows) plus multi-target release
  binaries.
