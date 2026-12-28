# Exposure

The service listens on loopback by default.

- `pair --remote local` keeps it local.
- `pair --remote tailscale` binds all interfaces so the tailnet address works.
- `pair --remote cloudflared` uses the configured tunnel: the named tunnel when one is
  set up, otherwise a quick tunnel. It prints the public URL.
- `pair --remote auto` prefers Tailscale when it is available, otherwise a quick tunnel.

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
`ocproxy doctor check` and the Cloudflared page's Run checks verify login,
credentials, DNS, connectors, and that the public URL answers.

## Turning Tailscale off and on

`tailscale off` removes ocproxy's serve handler, then disconnects the tailnet.
Serve config lives in tailscaled and comes back on the next `tailscale up`, so
disconnecting alone would re-publish the HTTPS URL later. If the tailnet is
already down but a handler is still configured, `off` reconnects for a second
or two to remove it. `--keep-tailnet` removes serve and stays connected.

When `pair --remote tailscale` moved the proxy to all interfaces, `off` restarts
it on the configured `host`. `--keep-bind` skips that. A bind chosen with an
explicit `--host` is left alone.

`tailscale on` connects the tailnet only. It does not publish serve; run
`tailscale serve` for that. `tailscale serve-stop` removes only ocproxy's
handlers. `tailscale reset` removes every serve handler on the machine.
`tailscale status` reads state without changing it, including handlers that
point at the wrong port or an old device name.

A public tunnel URL reaches the data plane and, unless `ui.expose` is
`false`, the dashboard login. Use client tokens on the data plane. Set
`cors_origins` when browser callers have known origins. `ocproxy doctor`
warns when any origin is allowed while the proxy is reachable beyond
loopback or a tunnel is running.

`ui.expose_tailscale` and `ui.expose_cloudflared` default to allowing the
dashboard. Set either to `false` to return 403 for the dashboard and its
API on that surface, including tailnet IP access. The local dashboard and
the token-protected data plane stay available. The same switches are on
the dashboard Settings page.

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

`tunnel stop` and `tailscale off` print how many sessions from that surface are
still valid. `--revoke-sessions` ends them; `ui.revoke_on_unexpose: true` makes
that the default. `ocproxy sessions revoke remote` ends every tunnel, tailnet,
and outside session and keeps local ones. Sessions from older versions have no
surface; they show as `unknown` and are included in every remote revoke.
