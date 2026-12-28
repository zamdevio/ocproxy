# Phase — Tailscale lifecycle (open)

**Status: OPEN — core done on `main`, follow-ups below.** Shared lifecycle lives in
`apps/cli/src/tailscale-control.ts` (tests: `tailscale-control.test.ts`), used by
`ocproxy tailscale` and the dashboard `/api/tailscale`.

Related: [`tunnel.md`](./tunnel.md) (cloudflared side of exposure),
[`dashboard-sessions.md`](./dashboard-sessions.md) (sessions outlive exposure).

## Why

- `tailscale off` ran `tailscale down` only. Serve config lives in tailscaled and comes
  back on the next `up`, so `off` → `on` silently re-published `https://<host>.ts.net`.
- tailscale **refuses serve edits while stopped** (`Tailscale is stopped.`) but still
  reads and restores the config, so a handler left on a stopped tailnet was dormant,
  not gone.
- `pair --remote tailscale` restarted the proxy on `0.0.0.0` and nothing moved it back
  (observed: bind `0.0.0.0`, `config.host` `127.0.0.1`).
- `tailscale serve-stop` was an alias for `serve reset`, which wipes **all** serve
  handlers on the machine.
- `tailscale status` ran `tailscale up` when the tailnet was down, undoing `off`.
- Renaming the device left a handler published under the old MagicDNS name.

## Done

- **`off` = serve removal, then `down`.** Removes only handlers proxying to ocproxy's
  port (running or configured). When every handler on the machine is ocproxy's, uses
  `serve reset` (exactly scoped, also clears old device names). `--keep-tailnet` keeps
  the connection.
- **Dormant handlers.** If the tailnet is already down but an ocproxy handler is
  configured, `off` reconnects briefly, removes it, and disconnects again (~1–2 s).
- **Bind follows exposure.** Service records carry `bindReason` (`tailscale-direct`
  from pair, `flag` from an explicit `--host`). `off` restarts the proxy on
  `config.host` when pairing (or an older build without a reason) moved it;
  `--keep-bind` opts out; an explicit `--host` is never undone.
- **`on` is `tailscale up` only.** Never re-publishes; says how to re-serve.
- **`serve-stop` is scoped**; `reset` keeps "wipe everything" and says so.
- **Read-only status** with the truth: tailnet state, serve URL → target port (and a
  mismatch with the running port), dormant/stale handlers, proxy bind vs config.
- **Dashboard parity.** `/api/tailscale` GET returns the same state; POST
  `serve|serve-stop|reset|on|off|rebind` (`off` takes `keep_tailnet`, `rebind`).
  The API restarts itself via a detached `service restart` after replying. Tailscale
  page: dormant/stale/mismatch notices, scoped Stop serve, "Reset all serve" labelled
  as such, Turn off options, "Move proxy to <config.host>".

## Open work

1. **Sessions on unexpose.** `off` prints that sessions stay valid; opt-in revoke lives
   in [`dashboard-sessions.md`](./dashboard-sessions.md).
2. **`service status`** should show the bind reason and drift too (only `tailscale
   status` does today).
3. **Docs.** `docs/guides/exposure.md`, `pairing.md`: off/on semantics, rebind.
4. **Bind to the tailnet IP only** instead of `0.0.0.0` (Tailscale IPs change on
   re-auth; WSL2 NAT) — still not doing, revisit later.

## Not doing

- Managing ACLs, Funnel, or tailnet auth keys.
- Talking to tailscaled's LocalAPI directly (it can edit serve while stopped, but it is
  a platform-specific socket with ETag writes; we keep shelling out to the CLI).
