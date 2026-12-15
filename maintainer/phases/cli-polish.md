# Phase: CLI polish

Contributor plan for completions, command output, JSON parity, and help.

## Goal

Shell completion covers commands, nested commands, flags, and fixed flag
values. Human output is formatted in one place and reports the useful facts.
JSON returns those same facts on commands that support it. Help follows the
expgov layout: Usage, Commands, Options, Examples, Related, and Workflows on
the root help.

## Done

- Completions for bash, zsh, fish, and PowerShell suggest nested commands,
  flags for the resolved command, and values for `--remote`, `--scopes`,
  `--action`, and `--expires`.
- `service status` and `gateway status` print state, pid, host, port, URL,
  health, uptime, configured address, and log path. Proxy status also prints
  autostart, tailscale, tunnel state, and dashboard availability on
  tailscale and cloudflared. `--json` returns the same fields.
- Tables use a dim header and a separator line. Status rows use the shared
  key/value formatter.
- `--json` is omitted from help for version, upgrade, help, and completion
  script printers. Those commands stay plain text when `--json` is passed.
- Help includes Usage, Examples, and Related. Root help includes Workflows.
  Section titles are colored on a terminal. `NO_COLOR=1` keeps the layout
  without color.

- Core owns the JSON envelope (`ok`, `kind`, `data`, `issues`, `meta`).
  CLI success output wraps the same facts the human rows show. Failures
  and usage errors under `--json` use that envelope, including `version`,
  `upgrade`, and unknown `help` targets. Completion scripts stay raw text.
- Service, pair, token, upstream, policy, config, tailscale, cloudflare,
  tunnel, nodes, gateway, egress, models, context, usage, inspector,
  doctor, capture, selftest, and completions status/auto print labeled
  rows or tables, with the next command when a list is empty or stopped.

## Still open

- Help Examples and Related are filled for the main groups. Nested commands
  fall back to a short example and the parent command. Give the nested
  commands their own examples where the fallback is too thin.

## Checks

`pnpm lint`, `pnpm typecheck`, `pnpm test`, help snapshots, and a live
`ocproxy service status` plus `ocproxy service status --json`.
