# Pairing flow

- `ocproxy pair [--remote auto|tailscale|cloudflared|local]` starts the unified
  server (dashboard + data plane on one port) and prints a fresh single-use
  pairing link (5-minute TTL). `--remote auto` prefers tailscale when it is
  available, else a cloudflared quick tunnel; `local` stays on loopback.
  Tailnet mode binds `0.0.0.0` so the printed local and tailnet URLs both work.
- The terminal QR renders only when a remote surface exists (tailnet or tunnel
  link): a loopback QR cannot be scanned by another device. Full-block
  rendering (`@ocproxy/core` QR encoder, verified against Nayuki's reference
  and jsQR) so phone cameras accept it; `pair url` shows a QR of the current
  remote link too.
- The `ui` command group is merged into `pair`; `pair token|status|stop|logout`
  manage it. `start --expose` is gone.
- P1.1 hardened it into an ephemeral pairing secret: `pair start|rotate` mints a
  single-use nonce (`ocpair_…`, 5-minute TTL); only its hash reaches the
  server through a `0600` runtime file that the server deletes on load.
  `?pair=<nonce>` signs in once, sets the HttpOnly session cookie and redirects
  to `/`; second use redirects to `/login`; a restart invalidates every link.
  Nothing lands in config or logs.
- P1.2 completed the surface: `pair start|status|stop|logout|rotate|token|url`
  (no `ui` command), `--remote auto|tailscale|cloudflared|local` documented in
  help, and `pair url` re-prints the current URLs (local/tailnet/tunnel, no
  secret) with a rotate hint.
