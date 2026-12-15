# Exposure

The service listens on loopback by default.

- `pair --remote local` keeps it local.
- `pair --remote tailscale` binds all interfaces so the tailnet address works.
- `pair --remote cloudflared` starts a quick tunnel and prints the public URL.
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
```

`--tunnel` issues a new `*.trycloudflare.com` URL. `--serve` points Tailscale
serve at the current port. A stopped quick tunnel no longer advertises its
previous URL.

Named tunnels keep their hostname. `tunnel rotate` refuses them until
`ocproxy tunnel clear`. Named tunnel commands are `login`, `check`, `list`,
`use`, `create`, `set`, `clear`, `status`, `dns`, and `route`.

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
