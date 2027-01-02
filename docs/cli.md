# CLI

`ocproxy help` lists every command. `ocproxy help <command>` shows one group.
`--quiet` hides success lines. `NO_COLOR=1` disables colour.

Human output uses labeled rows and tables. Success and warning lines that
are not a report still use a short prefix:

```text
[ocproxy] [ok] proxy started
[ocproxy] [warn] unknown flag
[ocproxy] [error] config is invalid
```

`--json` prints the same facts as the human output, wrapped in one envelope:

```json
{
  "ok": true,
  "kind": "service.status",
  "data": {},
  "issues": [],
  "meta": { "command": "service status", "version": "<cli-version>" }
}
```

`kind` is the command path with dots. `data` holds the result. A failure
sets `ok` to false, leaves `data` null, and writes the envelope to stderr.
Runtime failures exit 1. Usage failures exit 2.

`version`, `upgrade`, and `help` stay plain text on success. A failure from
those commands under `--json` still uses the envelope. Completion scripts
for bash, zsh, fish, and PowerShell stay raw text. `config export` prints a **redacted** config (no secrets) to stdout, or
writes it with `--save-to PATH`. Pass `--json` when the CLI envelope is
wanted instead. Full backup and restore with secrets, nodes, and state is available through
`ocproxy backup` — see [Backup and restore](./guides/backup.md).

A newly minted token is shown once, including in `data.token`.

## Common commands

| Command | Purpose |
|---------|---------|
| `service start\|stop\|restart\|status\|logs` | Background service. Start and status always show the local URL |
| `service enable\|disable` | Start the service at login, or stop doing that |
| `token add\|list\|get\|update\|rename\|rotate\|remove\|audit` | API tokens, optionally limited with `--providers` |
| `provider presets` | List curated provider presets (base URL + auth baked in) |
| `provider add\|set\|get\|presets\|list\|enable\|disable\|default\|probe\|test\|remove` | Providers. `upstream` is the older name. `--header "Name: value"` can be repeated (`set` replaces the set); `none` clears a value (`--rpm none`, `--api-key none`, `--base-url none` for the adapter default, `--default-model none`); `default --clear` drops the default; `--id <id>` sets a lowercase alphanumeric model-prefix ID (derived from the name when omitted). `probe NAME` uses `--format openai` when omitted; `probe --all` re-probes stale formats. `--session-mode auto|static|off` controls session affinity: `auto` uses a client hint, static override, or derived ID (default for OpenCode Go/Console); `static` refuses requests until a session is set or the client sends `x-opencode-session`; `off` disables it. `add --preset <id>` bakes the preset's base URL and type (`provider presets` for the list); explicit `--base-url`/`--format` override it, and the live probe still decides the format verdict |
| `context show\|set\|reset` | Context budget and trimming. `--token NAME` on any subcommand works on that token's own settings instead of the global ones; a field set to `inherit` drops the token's value, and `reset --token` drops all of them |
| `models` | Model catalogs. `--refresh` fetches them again and keeps the last list on failure |
| `policy token\|provider\|rule` | Limits and rules. `policy token set` / `policy provider set` edit in place (`policy upstream` is an older name). Rules: `policy rule add\|set\|move\|rm` (`set` edits in place and can rename with `--id`; `--rpm none` clears a limit; `move ID --to N`, 0 = checked first) |
| `settings show\|set` | Port, host, metrics, dashboard exposure, session settings, and timezone (`/api/settings`) |
| `storage status\|sweep\|clear` | Byte counts for config, usage, inspector, media, logs, audit, and `state/ocproxy.db`. `sweep` removes inspector media folders whose traces are gone. `clear <store> --older-than 30d` drops records older than that window; `--all` empties the store |
| `config set storage.inspector.enabled true\|false` | Turn inspector capture on or off. Default is off. Local-only, like other raw config writes |
| `config set schema_version 6` | Refused in normal use. Restores this CLI's schema only when the file was hand-edited to a newer number and can no longer load. `config import` also refuses a different `schema_version` |
| `cors list\|get\|set\|add\|remove\|reset` | Browser origins |
| `failover show\|set` | Failover settings in `config.json` (`--enabled true\|false`, `--max-retries N`); legacy `data/failover.json` migrates on load |
| `inspector replay <id>` | Re-send a captured trace to its provider with the provider's own credentials. The client path prefix is stripped, a converted trace is sent in the provider format, and configured egress is used |
| `nodes add\|rm\|set\|list\|probe\|wake\|status\|enable\|disable\|rotate\|enroll\|reset` | Mesh nodes. **`rotate`** = worker mint **new** node-session token (coexists; QR; `--expires` default 30d / `never`); **`enroll`** = primary Enroll (scan or paste) (same `host_id` merges tokens); **`reset`** = soft-cap usage + cooldown. Field changes via `set` |
| `egress add\|set\|remove\|list\|probe\|reset` | Exit rotation targets. **`set --from URL --to URL`** replaces one target |
| `sessions list\|revoke` | Dashboard auth sessions (`revoke all`, `remote`, `cloudflared`, `tailscale`, `outside`, or `<id>`). `pair logout` is revoke-all |
| `pair start\|rotate\|restart\|url\|logout\|assets` | Dashboard pairing, session revoke, and dashboard files |
| `tunnel start\|stop\|url\|rotate` | cloudflared tunnels |
| `tunnel use\|create\|clear\|route --dry-run` | Named tunnels. `use --hostname` is checked against the login zone; `route --dry-run` shows the existing record and the action; `route --force` replaces a record pointing elsewhere. Switching tunnels revokes dashboard sessions on the old hostname. See [Exposure](./guides/exposure.md) |
| `tailscale status\|serve\|serve-start\|serve-stop` | Tailnet access and HTTPS serve |
| `backup bundles\|export\|import` | Archive config, secrets, nodes, state, and logs; restore selected bundles with `--dry-run` and a safety copy. See [Backup and restore](./guides/backup.md) |
| `completions auto` | Detect the shell, then install completions and the man page |
| `doctor check` | Environment checks; creates missing directories on first run. Warns when the proxy bind drifted from config, and runs the tunnel checklist (login, credentials, DNS, process, connectors, `/health`) when cloudflared is installed |
| `doctor install` | Create the platform directories explicitly |
| `upgrade` | Check for a newer release |
| `upgrade --apply` | Install that release (recommended for release binaries; package installs prefer the matching pnpm/npm/bun line); silent service stop/start; TTY download progress; refused on source builds; Windows helper runs hidden |

Reachability is chosen by `pair start --remote auto|tailscale|cloudflared|local`,
plus `--tunnel` and `--serve`.

`pair start --tunnel`, `pair rotate --tunnel`, `pair restart --tunnel`, and
`pair url --tunnel` use the configured tunnel (a named tunnel is kept or
started; quick tunnels issue a new URL; `--quick` forces a quick tunnel). Human mode prints progress.
After the URL appears, DNS and health checks wait at most 15 seconds, then
the command prints its result. The URL may already answer before that check
finishes.

`pair start --serve`, `pair rotate --serve`, and `pair restart --serve` point
Tailscale serve at the current port. The serve hostname stays the same.

The service listens on one port. The default is `7410`, unless `port` is set
in the config or `--port` is passed. `--host` and `host` choose the bind
address. The default is `127.0.0.1`, and the service follows the config:
pairing never changes it silently. Tailscale reachability comes from
`tailscale serve`, which targets loopback. For the direct tailnet-IP link,
`pair start --widen` (or Tailscale → **Bind tailnet IP**) sets `host` to the
current tailnet IP only, never `0.0.0.0`; loopback stays available as a
companion listener so local control and cloudflared keep working. If a
tailnet re-auth changes the IP, `pair start --remote tailscale` or
`tailscale on` refreshes the saved bind and restarts on the new address.
cloudflared connects to the loopback address of that port.
`service start` and `service status` always print the local URL
`http://{host}:{port}`.

Registered nodes are backends behind `/v1` (provider-first mesh). See
[Nodes and mesh](./guides/nodes.md).

If the port is busy, start fails and names the process that holds it. It
does not move to another port. `--yes` or `-y` stops the holder only when
it is ocproxy. Any other process is left running, and the error prints the
stop command for this system. On Linux and macOS that is `kill <pid>`, then
`kill -9 <pid>` if it stays up. On Windows it is `taskkill /PID <pid>`, then
`taskkill /F /PID <pid>`.

A missing Tailscale binary is treated as unavailable, so local pairing still
works on a machine without Tailscale.

`completions guide` prints per-shell Tab notes, load examples, and a
capability table (fish is richest; bash/zsh/PowerShell are Tab-functional).
`completions auto` checks that the detected shell exists before writing
files, then reminds you to press Tab in a new shell. `completions bash`,
`zsh`, `fish`, and `powershell` print a script for manual setup. Fish
completions include command descriptions and flags; the right arrow accepts
a unique completion or the shared prefix. `completions man` installs the man
page on Linux and macOS so `man ocproxy` can find it. Redirect the command to
print the page instead. Windows has no man reader, and the command says so.
