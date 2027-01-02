# Exposure

The service listens on loopback by default.

- `pair start --remote local` keeps it local.
- `pair start --remote tailscale` keeps the configured bind and publishes `tailscale serve` (HTTPS, targeting loopback) at the current port.
- `pair start --widen` (or Tailscale → **Bind tailnet IP**) binds the current tailnet IP only for the direct `http://<tailnet-ip>:<port>` link. Loopback stays available as a companion listener, so local control, cloudflared, and serve keep working while LAN interfaces stay closed. It never binds `0.0.0.0`.
- If Tailscale re-auth assigns a new tailnet IP, the saved bind is refreshed on `pair start --remote tailscale` and `tailscale on`; status flags a stale tailnet bind until refreshed.
- `pair start --remote cloudflared` uses the configured tunnel: the named tunnel when one is
  set up, otherwise a quick tunnel. It prints the public URL.
- `pair start --remote auto` prefers Tailscale when it is available, otherwise a quick tunnel.

```bash
ocproxy pair start --remote local
ocproxy pair rotate --tunnel
ocproxy pair rotate --serve
ocproxy tunnel start
ocproxy tunnel url
ocproxy tunnel rotate
ocproxy tunnel stop
ocproxy tailscale status
ocproxy tailscale serve
ocproxy tailscale serve-stop
ocproxy tailscale off
ocproxy tailscale on
```

`--tunnel` issues a new `*.trycloudflare.com` URL. `--serve` points Tailscale
serve at the current port. A stopped quick tunnel no longer advertises its
previous URL.

Named tunnels keep their hostname. `tunnel rotate` refuses them until
`ocproxy tunnel clear`. Named tunnel commands are `login`, `check`, `list`,
`use`, `create`, `set`, `clear`, `status`, `dns`, and `route`. `tunnel start`
starts the configured mode; `--quick` runs a quick tunnel instead. If the new
tunnel fails to start, the one it replaced is started again. Quick tunnels that
Cloudflare rate-limits are retried twice before the command fails.

While the service runs, it restarts a tunnel that exits on its own, in the same
mode, up to three times in ten minutes. A quick tunnel comes back with a new
URL. `tunnel stop` is never undone, and a tunnel is not started on boot.
`ocproxy doctor check` and the Tunnel page's Run checks verify login,
credentials, DNS, connectors, and that the public URL answers.

## Named tunnel hostnames

`cloudflared tunnel login` ties the login to one Cloudflare zone. `tunnel use
--hostname` checks the hostname against that zone through the Cloudflare API,
using the token in `cert.pem`, and refuses one outside it. Otherwise cloudflared
would route `proxy.other.org.example.com`. When another zone in the account
holds the hostname, the error names it. Without an API token in `cert.pem` the
check is skipped and reported as not checked.

`tunnel route --dry-run` shows the zone, the records at the hostname today,
and the action: `create`, `unchanged` (already routes to this tunnel),
`overwrite`, or `blocked` (outside the zone). `tunnel route` skips a route
that is already in place, and replaces an A, AAAA, or CNAME record pointing
elsewhere only with `--force`. The Tunnel page has the same Preview route
button and an overwrite checkbox.

## Turning Tailscale off and on

`tailscale off` removes ocproxy's serve handler, then disconnects the tailnet.
Serve config lives in tailscaled and comes back on the next `tailscale up`, so
disconnecting alone would re-publish the HTTPS URL later. If the tailnet is
already down but a handler is still configured, `off` reconnects for a second
or two to remove it. `--keep-tailnet` removes serve and stays connected.

On versions before 0.6.0, `pair start --remote tailscale` could move the proxy to all
interfaces; `off` restarts it on the configured `host` when a record like that
is still around. `--keep-bind` skips that. A bind chosen with an explicit
`--host` (or a confirmed tailnet-IP bind) is left alone.

`tailscale on` connects the tailnet and refreshes a saved tailnet-IP bind
after re-auth. It does not publish serve; run `tailscale serve` for that. `tailscale serve-stop` removes only ocproxy's
handlers. `tailscale reset` removes every serve handler on the machine.
`tailscale status` reads state without changing it, including handlers that
point at the wrong port or an old device name.

A public tunnel URL reaches the data plane and, unless the dashboard is
exposed, the dashboard login. Use API tokens on the data plane. Set
`cors_origins` when browser callers have known origins. `ocproxy doctor check`
warns when any origin is allowed while the proxy is reachable beyond
loopback or a tunnel is running.

`ui.expose` is the master switch for every remote dashboard surface, and
`ui.expose_tailscale` / `ui.expose_cloudflared` gate each surface below it.
All three default to on. Turning on either surface switch also turns on
`ui.expose` (unless the same settings patch explicitly sets `expose: false`);
`ocproxy config set ui.expose_tailscale true` and
`ocproxy config set ui.expose_cloudflared true` do the same, so the recovery
command actually unblocks the surface. Turning a surface off, or turning the
master off, returns 403 for the dashboard and its API on the affected
surface(s), including tailnet IP access. For addresses that match neither a
tailnet nor a tunnel host (`outside`), both surface switches must be on. The
local dashboard and the token-protected data plane stay available. The same
switches are on the dashboard Settings page: **Allow dashboard on remote
surfaces** is the master, and the Tailscale / Cloudflared switches need it on.
The blocked recovery page and dashboard banner name the actual closed
gate(s): master, tailnet, tunnel, or the required combination, with the
matching `ocproxy config set` command(s).

The Cloudflared and Tailscale dashboard pages start, stop, and rotate those
surfaces. Stopping the surface this browser is using asks for confirmation
first.

Dashboard session cookies are `Secure` on HTTPS tunnel and Tailscale serve
surfaces.

## Sessions outlive exposure

Stopping a surface does not sign browsers out. A named tunnel keeps its
hostname, so a browser that signed in through it is still signed in after
`tunnel stop` and `tunnel start`. Each session records the surface it was
created on (`ocproxy sessions list`).

Switching tunnels does sign browsers out of the old one. When `tunnel use`,
`tunnel set`, or `tunnel clear` changes the tunnel or its hostname, sessions
created on the previous hostname are revoked; leaving quick tunnels revokes
sessions on `*.trycloudflare.com`. Local and tailnet sessions stay. This works
while the service is stopped too.

`tunnel stop` and `tailscale off` print how many sessions from that surface are
still valid. `--revoke-sessions` ends them; `ui.revoke_on_unexpose: true` makes
that the default. `ocproxy sessions revoke remote` ends every tunnel, tailnet,
and outside session and keeps local ones. Sessions from older versions have no
surface; they show as `unknown` and are included in every remote revoke.
