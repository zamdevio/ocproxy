# Phase: CLI

`apps/cli`, published as `@zamdevio/ocproxy`, bin `ocproxy`. Composition root
only: parse, call packages, format. No business logic here.

## Output contract

- Human mode: one line per fact, `✓` success, `✗` failure, no decoration.
- `-j`, `--json`: machine output on stdout, errors as JSON on stderr.
- `-v`, `--verbose`: extra context on stderr only.
- `--quiet`: suppress success lines.
- Exit codes: `0` ok, `1` runtime error, `2` usage error.
- Minimal, steady report style: short headings, aligned tables, no spinners,
  no colour when stdout is not a TTY.

## Command tree

```
ocproxy start [--port N] [--host H] [--expose local|tailscale|cloudflared]
ocproxy stop | restart | status
ocproxy logs [--follow] [--client NAME] [--upstream NAME] [--json] [run-id]
ocproxy token add|list|get|remove|rename|update NAME [VALUE] [--expires never|30d|...]
ocproxy upstream add|list|set|remove|default
ocproxy policy client|upstream NAME [--rpm N] [--allow ...] [--deny ...]
ocproxy models [--upstream NAME] [--json] [--refresh]

ocproxy expose [status] | use <local|tailscale|cloudflared>
ocproxy tailscale status|ip|serve|reset|on|off
ocproxy cloudflare check|version|install
ocproxy tunnel login|check|list|use|create|set|clear|status|dns|route

ocproxy nodes list|add|rm|enable|disable|probe|wake|status|rotate
ocproxy egress list|add|rm|probe|reset
ocproxy ui [--port N] | status | stop
ocproxy capture | selftest
ocproxy deps check|install          (alias: doctor)
ocproxy version | help
```

Every command implements `--help`.

## Structure

```
apps/cli/src/
  index.ts        dispatch only
  args.ts         flag parsing
  output.ts       human/json/verbose helpers
  commands/       one module per command group
```

## Packaging

- Build with `bun build` into a single `dist/cli.js`.
- Bundle `@ocproxy/*` and runtime deps; do not publish workspace deps.
- Resolve `dist/web` relative to the bundle, with a source-tree fallback in dev.
