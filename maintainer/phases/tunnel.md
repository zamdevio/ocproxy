# Phase — Tunnel robustness & lifecycle (done)

**Status: DONE (2026-12-28).** Receipts:
[`exposure-lifecycle`](../shipped/exposure-lifecycle.md),
[`tunnel-hostname`](../shipped/tunnel-hostname.md). Shared lifecycle lives in
`apps/cli/src/tunnel-control.ts` (tests: `tunnel-control.test.ts`), used by
`ocproxy tunnel`, `ocproxy pair`, and the dashboard `/api/tunnel`.

Related: [`tailscale.md`](./tailscale.md) (tailnet/serve lifecycle),
[`dashboard-sessions.md`](./dashboard-sessions.md) (why a stable hostname keeps you
signed in).

## Why

`ocproxy tunnel` wraps `cloudflared` for two very different modes (anonymous quick
tunnels vs. pre-created named tunnels) but treated them almost interchangeably, and
three callers (CLI, pair, dashboard) each had their own copy of the start logic:

- `pair --tunnel` stopped *any* running cloudflared, including a healthy named tunnel,
  and started a quick one; `pair --remote cloudflared` always started a quick one.
- Named-tunnel URLs were read from a log that still held stale `trycloudflare` URLs.
- The dashboard's start/rotate path called CLI helpers that end in `process.exit` on
  failure. A slow quick-tunnel rotate from the dashboard could kill the service.
- No id resolution, no `credentials-file:`, no mode tracking, no DNS overwrite, no way
  to refresh a stale `cert.pem`, and the record port was cloudflared's meaningless
  picked port.

## Done

- **One lifecycle module.** `ensureTunnel` keeps a healthy tunnel of the right mode
  and port, validates a named setup *before* stopping anything, replaces the other
  mode only after validation, and throws `ControlError` (CLI → `fail`, API → 400).
- **Pairing uses the configured tunnel.** Named configured → kept (started if
  stopped), link uses the hostname, labelled `(named, stable)`. Quick → rotates on
  `--tunnel` as before, labelled `(quick, changes on restart)`. `--quick` forces quick.
- **Legacy records.** Records from older builds (no `mode`, bogus port) don't trigger
  a restart: named target port is read from `cloudflared.yml`.
- **State.** `tunnel status` reports running mode, configured mode, connectors
  (`Registered tunnel connection` lines in the current run's log), hostname, URL.
- **Log hygiene.** Every start keeps the previous log as `.1` and starts empty, so
  stale URLs can't leak.
- **Named setup checks.** Missing cert or credentials json → clear error instead of
  running blind. `tunnel use` validates the hostname (domain, no IP/path) and drops a
  stale id when switching tunnels. `tunnel create --use [--hostname]` selects it.
- **Quick 429.** `Tunnelstore request failed` / 429 in the log → explicit error.
- **DNS.** `route`/`dns` overwrite only on the exact conflict error or `--force`;
  output says whether a record was replaced.
- **Login refresh.** `tunnel login` backs up `cert.pem`, restores on failure.
- **Dashboard parity.** Cloudflared page shows running/configured mode, connectors,
  login state; Start (configured mode), "Start quick instead" (confirms before
  replacing a named tunnel), "Switch to named", Rotate URL only for quick,
  Route DNS with an explicit overwrite checkbox.

## Hostname, zone, and route preview (done 2026-12-28)

- **Cloudflare API.** `cloudflare-api.ts` reads the token `cloudflared tunnel login`
  writes into `cert.pem` (`zoneID`, `accountID`, `apiToken`) and makes read-only calls:
  the login zone, account zones, DNS records by name. No extra token to configure.
- **Zone validation.** `tunnel use --hostname` refuses a hostname outside the login
  zone (cloudflared would otherwise route `host.zone`), naming the account zone that
  holds it when there is one. No API token → saved with "zone not checked".
- **Route preview.** `tunnel route --dry-run` / dashboard Preview route:
  `create` / `unchanged` / `overwrite` / `blocked` / `unknown` with the existing
  A/AAAA/CNAME records and the `<id>.cfargotunnel.com` target.
- **Route.** Skips an in-place route; replaces a record pointing elsewhere only with
  `--force` (the old auto-overwrite on the conflict error is gone).
- Lives in `tunnel-hostname.ts` (selection, zone, route), split out of
  `tunnel-control.ts`.

Shipped since: restore the previous tunnel when a replacement fails to start;
quick 429 retried at 5 s and 15 s before failing (no orphan process); `doctor check`
tunnel checklist (login, credentials, public DNS, process/mode, connectors, `/health`),
also on the Cloudflared page as "Run checks" (`GET /api/tunnel/checks`); `service
status` and Overview show the tunnel mode. Crash-only supervision
(`tunnel-supervisor.ts`, decided 2026-12-28): the service restarts a cloudflared it saw
alive that then died, same mode, max 3 per 10 min; never on boot, never after a stop.

## Out of scope

- Replacing cloudflared with another transport.
- Multi-tunnel / per-client tunnel routing.
- Automatic certificate renewal beyond the backup-and-relogin flow.

