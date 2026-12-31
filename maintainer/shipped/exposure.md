# Exposure — tunnel lifecycle, hostname, tailscale, remote sessions

**Landed 2026-12-28.** Three pieces of work that shipped together: tunnel
robustness, tunnel hostname/zone/route, and remote dashboard session hygiene.
Merged from `tunnel.md`, `tunnel-hostname.md`, `exposure-lifecycle.md`, and
`dashboard-sessions.md`.

## Tunnel robustness & lifecycle

`ocproxy tunnel` wraps `cloudflared` for two very different modes (anonymous quick
tunnels vs. pre-created named tunnels). Before this work the three callers (CLI,
pair, dashboard) each had their own copy of the start logic:

- `pair --tunnel` stopped *any* running cloudflared, including a healthy named tunnel,
  and started a quick one; `pair --remote cloudflared` always started a quick one.
- Named-tunnel URLs were read from a log that still held stale `trycloudflare` URLs.
- The dashboard's start/rotate path called CLI helpers that end in `process.exit` on
  failure. A slow quick-tunnel rotate from the dashboard could kill the service.
- No id resolution, no `credentials-file:`, no mode tracking, no DNS overwrite, no way
  to refresh a stale `cert.pem`, and the record port was cloudflared's meaningless
  picked port.

Shipped:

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

Later additions: restore the previous tunnel when a replacement fails to start;
quick 429 retried at 5 s and 15 s before failing (no orphan process); `doctor check`
tunnel checklist (login, credentials, public DNS, process/mode, connectors, `/health`),
also on the Cloudflared page as "Run checks" (`GET /api/tunnel/checks`); `service
status` and Overview show the tunnel mode. Crash-only supervision
(`tunnel-supervisor.ts`, decided 2026-12-28): the service restarts a cloudflared it saw
alive that then died, same mode, max 3 per 10 min; never on boot, never after a stop.

## Tunnel hostname, zone, and route preview

- **API access without setup.** `cloudflare-api.ts` reads the token `cloudflared tunnel login`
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
- **Switch revoke.** `replacedTunnelHost(previous, next)`; CLI via loopback
  `POST /api/sessions/revoke-host` (or filters `sessions.json` when the service is down),
  dashboard via `SessionHook.revokeHost`.

**Verified live** with the global CLI (isolated home, real cert, no DNS writes):
out-of-zone hostname refused; `oc.zamdev.dev` on its own tunnel → `unchanged`, on another
tunnel → `overwrite` and plain `route` refused; free name → `create`. Session on the
tunnel host 401 after `tunnel use`, local 200; dashboard `use` from quick revoked the
`*.trycloudflare.com` session.

Tests: `tunnel-hostname.test.ts` (fake API: token parse, create/unchanged/overwrite/
blocked/no-token, use refuses + reports, switch host rules, offline revoke),
`dashboard-sessions.test.ts` (host patterns).

## Exposure lifecycle

- **Control modules.** `tunnel-control.ts` and `tailscale-control.ts` own the lifecycle
  and never print or exit; they throw `ControlError` (`control.ts`). The CLI wraps them
  with `controlOrFail`, the dashboard API returns 400. Same code path for both.
- **Tunnel.** `ensureTunnel` keeps a healthy tunnel of the configured mode and port and
  validates named setup before stopping anything. `pair --tunnel` keeps a named tunnel
  (same pid, hostname link, labelled stable) and only rotates quick ones. Legacy
  records read the named target port from `cloudflared.yml` instead of restarting.
- **Tailscale.** `off` removes ocproxy's serve handler(s), then `down`; a dormant handler
  on a stopped tailnet gets a brief `up` → remove → `down`. `on` is `up` only. Service
  records carry `bindReason`, so `off` restores `config.host` after pairing moved the
  bind, but never undoes an explicit `--host`. `serve-stop` is scoped; `reset` is the
  wipe-all. `status` is read-only.
- **Sessions.** Each dashboard session records `surface` + `host` (legacy rows are
  `unknown`). Optional remote sliding TTL and explicit absolute cap. `tunnel stop` /
  `tailscale off` report still-valid sessions and take `--revoke-sessions`
  (`ui.revoke_on_unexpose`). `sessions revoke remote|cloudflared|tailscale|outside`.
- **Dashboard parity.** Cloudflared, Tailscale, and Sessions pages expose every action
  above; the Tailscale API restarts its own service via a detached
  `service restart` after replying.
- **The oc.zamdev.dev scare** was a persisted session cookie on a stable hostname, not a
  bypass. The surface column and revoke-on-stop are the fix.

Tests: `tunnel-control.test.ts`, `tailscale-control.test.ts`, `dashboard-sessions.test.ts`.

## Remote dashboard session hygiene

**Verified first (not a bypass).** Probed `https://oc.zamdev.dev` with no cookie right
after `tunnel start` (named mode): `/`, `/metrics`, `/assets/` → 302 `/login`;
`/api/session`, `/api/config`, `/api/sessions` → 401; `/?pair=bogus` → `/login`;
`GET /openai/v1/models` with no token → 401; remote `POST /api/pair/mint` → 403.

The browser got in because it **already held a valid session cookie**:

- Sessions persist to `state/sessions.json` and survive service, tunnel, and machine
  restarts.
- This machine's config: `ui.session_ttl_ms = 86400000` (24 h sliding),
  `ui.session_max = 10`. Absolute cap was `ttl × 8`, so **8 days** with regular use.
- A **named tunnel keeps the same hostname**, so the host-scoped cookie still matches.
  With quick tunnels every restart was a new `*.trycloudflare.com` host, so the old
  cookie never applied — that is the "it was better before" difference.
- `sessions list` showed 10 live sessions, all labelled only by user agent, with no
  surface/host recorded.

Shipped:

- `dashboard-sessions.ts` holds policy: surface type, lifetime, expiry, revoke scopes.
  `ui.ts` keeps the session map and records `surface` + `host` at creation
  (`remoteSurface(req) ?? 'local'`). Legacy rows load as `unknown`.
- Lifetime: `ui.session_ttl_ms` (default 12 h sliding), `ui.session_ttl_remote_ms`
  for tailscale/cloudflared/outside (defaults to the local value — opt-in),
  `ui.session_max_age_ms` (defaults to sliding × 8, today's behavior). The cookie
  `maxAge` follows the surface TTL.
- Revoke scopes: `remote` (tailscale + cloudflared + outside), or one surface.
  `unknown` rows match every scope, since they may have come from a public host.
  `local` is never a scope. Loopback route `POST /api/sessions/revoke-surface`.
- `sessions list` shows surface/host; `sessions revoke all|remote|cloudflared|tailscale|outside|<id>`.
- `tunnel stop` and `tailscale off` take `--revoke-sessions` (or `ui.revoke_on_unexpose`);
  without it they print `N sessions still valid` with the revoke command.
- Dashboard: Sessions page surface column + "Revoke remote"; Cloudflared "End tunnel
  sessions on stop"; Tailscale off option. The API returns `sessions: {revoked|still_valid}`.
- `tunnel use` / `set` / `clear` / `create --use` that change the tunnel or hostname
  revoke sessions on the previous host (`*.trycloudflare.com` when leaving quick).
  By host, not surface: local and tailnet sessions stay.

Open decisions kept: remote TTL defaults opt-in so nobody gets logged out on upgrade;
`revoke_on_unexpose` is one switch for both surfaces, per-surface only if asked.

Not doing: device binding / IP pinning of cookies (breaks mobile + tunnels, weak
signal); auto-revoking on every tunnel restart by default.
