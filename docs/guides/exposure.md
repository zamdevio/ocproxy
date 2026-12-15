# Exposure

The service listens on loopback by default.

- `pair --remote local` keeps it local.
- `pair --remote tailscale` binds all interfaces so the tailnet address works.
- `pair --remote cloudflared` starts a quick tunnel and prints the public URL.
- `pair --remote auto` prefers tailscale when it is available, otherwise a
  quick tunnel.

```bash
ocproxy tunnel start
ocproxy tunnel url
ocproxy tunnel rotate
ocproxy tunnel stop
ocproxy tailscale status
```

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

Dashboard session cookies are `Secure` on HTTPS tunnel and tailscale serve
surfaces.
