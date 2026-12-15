# Phase: CLI

`apps/cli`, published as `@zamdevio/ocproxy`, bin `ocproxy`. Composition root
only: parse, call packages, format. No business logic here.

## Output contract

- Human mode: labeled rows and tables from `apps/cli/src/style.ts`. Short
  success, warning, and error lines keep the `[ocproxy]` prefix.
- `-j`, `--json`: the core envelope on stdout. Failures write the same
  envelope to stderr. Fields: `ok`, `kind`, `data`, `issues`, `meta`.
- `version`, `upgrade`, and `help` stay plain text on success. Their
  failures under `--json` still use the envelope.
- Completion scripts stay raw text.
- `config export` writes the config document unless `--json` is passed.
- `-v`, `--verbose`: extra context on stderr only.
- `--quiet`: suppress success lines.
- Exit codes: `0` ok, `1` runtime error, `2` usage error.
- Minimal, steady report style: short headings, aligned tables, no spinners,
  no colour when stdout is not a TTY.
- The envelope lives in `packages/core/src/output-contract.ts`. The CLI
  formats and prints it; it does not invent a second shape.

## Command tree

Every command and subcommand below is registered once and gets `--help`.

| Command | Subcommands | Purpose |
|---------|-------------|---------|
| `start` | | run the unified server (`--port --host --fg`): dashboard at `/`, data plane at `/openai/v1`, `/v1`, `/anthropic/v1`, `/google/v1beta`, `/<upstream>/v1` |
| `stop`, `restart`, `status` | | lifecycle and health of the unified server |
| `logs` | `delete` | read, follow, filter, prune logs |
| `token` | `add list get remove rename update rotate migrate audit` | client tokens, `--scopes proxy\|gateway`, `--expires never\|30d`, `--grace` rotation |
| `upstream` | `add list set remove default test` | providers |
| `policy` | `client upstream rule` | limits, allow/deny, ordered rules |
| `models` | | catalogs, `--refresh`, `--json` |
| `usage` | | counters and quotas |
| `config` | `get set unset list path edit validate migrate export import` | settings |
| `expose` | `status use` | choose reachability surface |
| `tailscale` | `status ip serve reset on off` | tailnet surface |
| `cloudflare` | `check version install` | cloudflared binary |
| `tunnel` | `login check list use create set clear status dns route` | cloudflared tunnels |
| `nodes` | `list add rm enable disable probe wake status rotate set` | quota pool |
| `egress` | `list add rm probe reset` | exit rotation |
| `pair` | `start status stop logout rotate token url` | mint fresh links on the running service (no restart); optional `--remote auto\|tailscale\|cloudflared\|local`; QR only when a remote surface exists |
| `capture`, `selftest` | | free-lane fingerprint refresh and offline check |
| `service` | `start stop restart status logs` | the unified background service (`--fg`, `--port`, `--host`; logs: proxy, cloudflared, gateway) |
| `doctor` (alias `deps`) | `check install` | environment checks |
| `completions` | `bash zsh fish` | shell completions |
| `upgrade`, `version`, `help` | | maintenance |

## Help contract

Every level supports help, and help is generated from one command registry so
it cannot drift:

```
ocproxy --help | -h | help
ocproxy help <cmd>
ocproxy help <cmd> <subcmd>
ocproxy <cmd> --help | -h
ocproxy <cmd> <subcmd> --help | -h
```

Each entry declares: name, summary, usage line, arguments, options with
defaults, and one example. `ocproxy help` with no args equals `ocproxy --help`.
An unknown command exits `2` and suggests the closest match.

## Completions

Bash, zsh, and fish completions are generated from the same registry
(`ocproxy completions bash|zsh|fish`). No hand-maintained duplicate command
lists.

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
