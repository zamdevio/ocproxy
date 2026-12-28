# Phase — Tunnel robustness & lifecycle (open)

**Status: OPEN (partial fixes in the working tree, uncommitted).** The pass below lives
in uncommitted edits to `apps/cli/src/commands/tunnel.ts`, `services.ts`, and
`registry.ts` on top of 0.4.0. Before it can ship, refresh the three stale help
snapshots it breaks (`tunnel use`, `tunnel dns`, `tunnel route` in
`apps/cli/src/__snapshots__`). Lifecycle work below is still open.

Related: [`tailscale.md`](./tailscale.md) (tailnet/serve lifecycle),
[`dashboard-sessions.md`](./dashboard-sessions.md) (why a stable hostname keeps you
signed in).

## Why

`ocproxy tunnel` wraps `cloudflared` for two very different modes (anonymous quick
tunnels vs. pre-created named tunnels) but treated them almost interchangeably:

- A named tunnel's URL was reported from the cloudflared log, which still
  contained a stale `*.trycloudflare.com` hostname from an earlier quick run, so
  `tunnel status`, `tunnel url`, and `pair status` printed the wrong URL.
- `tunnel use NAME` never resolved or stored the tunnel id, so the generated
  `cloudflared.yml` omitted `credentials-file:` and relied on cloudflared
  re-resolving the name from the origin cert.
- `tunnel start` did not stop a running tunnel of the other mode, so switching
  quick↔named silently no-op'd ("already running") and left a stale process.
- `tunnel dns`/`route` failed on any pre-existing DNS record instead of
  overwriting, forcing a manual `cloudflared tunnel route dns -f`.
- `tunnel login` refused to overwrite an existing `cert.pem` (cloudflared exits 0
  while doing nothing), so a stale/invalid cert could not be refreshed through
  ocproxy.
- cloudflared's own record port was meaningless for named tunnels (it binds no
  local port), yet it was displayed as the tunnel's port.
- Quick-tunnel logs were never truncated on a normal `tunnel start`, so
  `quickTunnelUrl()` could return a previous hostname until the new one appeared.

## In the working tree (uncommitted)

- Mode-aware URL resolution (`liveTunnelUrl`, `tunnel status`, `tunnel url`) using
  the running process's recorded mode, falling back to configured mode.
- `tunnel use` now resolves and stores the tunnel id (via `cloudflared tunnel info`,
  falling back to `tunnel list`) and accepts a positional hostname.
- `tunnel start` resolves a missing id, writes `credentials-file:` into the yml,
  clears stale logs, tracks `mode` on the service record, and stops a running
  tunnel when switching modes.
- `tunnel dns`/`route` retries with `--overwrite-dns` on an "already exists"
  conflict (and `--force`/`-f` forces it).
- `tunnel login` backs up an existing `cert.pem` before re-running login and
  restores it on failure.
- Named-tunnel status reports the proxy port instead of cloudflared's dummy port.

## Open work (this phase)

### Pairing uses the configured tunnel (do first)

Verified 2026-12-28 in `apps/cli/src/commands/pair.ts`:

- `pair start|rotate|url --tunnel` call `rotateQuickTunnelWait()`, which **stops any
  running cloudflared** (including a healthy named tunnel) and starts an anonymous quick
  tunnel. With `cloudflared.tunnel` configured, `pair --tunnel` tears down
  `https://oc.zamdev.dev` and hands out a `*.trycloudflare.com` link instead.
- `pair --remote cloudflared` (no `--tunnel`) starts cloudflared with a hard-coded
  `tunnel --url …` and no `mode`, so it is always quick and the record is untagged.

Expected behavior:

- **Named configured** (`cloudflared.tunnel` + `hostname`): `--tunnel` / `--remote
  cloudflared` ensure the named tunnel is running (start it if stopped, never restart a
  healthy one), and the link uses the configured hostname. No rotation.
- **Quick (nothing configured)**: today's behavior: start (or, on `--tunnel`, rotate)
  a quick tunnel and wait for the new URL.
- **Explicit override**: `--quick` forces a quick tunnel even when a named one is
  configured, stopping the named one only after the quick URL is ready.
- One shared `ensureTunnel(ctx, port, { rotate, forceQuick })` in `services.ts` used
  by `tunnel start`, `pair`, and `pair url`, so mode logic exists once.
- `pair` output names the mode: `tunnel  https://oc.zamdev.dev/?pair=…  (named)` vs
  `(quick, changes on restart)`.

### Lifecycle & state

1. **Single source of truth for "current mode".** Today mode is inferred from
   `config.cloudflared.tunnel` (named) vs. absent (quick) *and* from the service
   record's `mode`. Reconcile these: persist an explicit `mode` in config, and
   make `--quick`/named selection in `tunnel start` authoritative without
   mutating config unexpectedly.
2. **Atomic mode switching.** Stopping the old process and starting the new one
   should be transactional: if the new start fails, restart the previous mode and
   restore config. Currently a failed named start leaves no tunnel running.
3. **Stale process detection.** `isRunning` only checks the pid. Add a
   cloudflared-specific health probe (metrics endpoint / tunnel info) and
   auto-clear stale service records so `tunnel start` doesn't report "already
   running" for a dead process.
4. **Log hygiene.** Truncate/rotate the cloudflared log on *every* start (not
   just when over size), and parse only the current run's output (offset-based)
   so old hostnames can never leak into `quickTunnelUrl()`.

### Named tunnels

5. **Create-and-use flow.** `tunnel create` should optionally save the new
   tunnel as the configured one and guide the hostname step; `tunnel use` should
   validate the tunnel exists and is owned by the logged-in account before saving.
6. **Credentials discovery.** Prefer an explicit `credentials-file:` (already
   done) but also handle the case where the json is missing by re-running
   `cloudflared tunnel token` / recreating credentials.
7. **DNS route UX.** Detect an existing conflicting record and show a diff
   (current → tunnel CNAME) before overwriting; support `--dry-run`. Keep
   `--force` as the opt-in destructive path, with auto-overwrite only on the
   exact "already exists" error.
8. **Hostname validation.** Validate that `--hostname` is a fully-qualified
   domain in a zone the logged-in account controls before saving; reject
   schemes/paths and bare IPs.

### Quick tunnels

9. **URL readiness.** Replace the fixed 60-iteration / 30s polling with a
   bounded wait that adapts to the recorded typical time and surfaces a clear
   "not ready" state instead of a stale URL.
10. **Rate-limit handling.** Quick tunnel provisioning can return HTTP 429
    ("Tunnelstore request failed"). Detect this in the log and retry with
    backoff, or fall back to a named tunnel if configured.
11. **Rotation safety.** `tunnel rotate` should not print/return until the new
    hostname resolves *and* `/health` answers (already partially implemented);
    make the DNS/health budget configurable and report which check failed.

### Pairing integration

12. **Tunnel URL in pairing.** `pair status` and the dashboard should use the
    same mode-aware resolver and indicate whether the URL is quick (ephemeral) or
    named (stable), so users know a quick URL will change on restart.
13. **Auto-restart.** Supervise cloudflared alongside the proxy (autostart) and
    restart it on exit, preserving the chosen mode; expose status in
    `service status`.

### Observability

14. **Structured tunnel state.** Add `ocproxy tunnel status --json` fields for
    `mode`, `connector_id`, `connections`, `dns_routed`, and `last_error` parsed
    from `cloudflared tunnel info` and the log.
15. **Doctor integration.** `doctor check` should verify: logged in, tunnel
    exists, credentials file present, DNS routed, process running, and URL
    answering `/health`, with actionable fixes.

## Out of scope until this phase executes

- Replacing cloudflared with another transport.
- Multi-tunnel / per-client tunnel routing.
- Automatic certificate renewal beyond the backup-and-relogin flow.

## Done when (implementation)

- `pair --tunnel` / `--remote cloudflared` with a named tunnel configured keep that
  tunnel running and print its hostname; only `--quick` or an unconfigured setup yields
  a trycloudflare URL.
- Mode switches are transactional and never leave a stale process or stale URL.
- `tunnel status`/`url`/`pair status` agree on the live URL for both modes.
- `doctor check` covers the full tunnel checklist and passes on a healthy setup.
- Quick-tunnel 429s and named-tunnel missing-credential cases are handled with
  retry or a clear, actionable error.
- Docs (`docs/guides/exposure.md`) and help snapshots updated.
