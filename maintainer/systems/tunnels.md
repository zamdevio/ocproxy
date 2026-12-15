# Tunnels

- Quick tunnels default (random `*.trycloudflare.com`).
- `ocproxy tunnel rotate` stops and restarts a quick tunnel, then waits for the new URL.
- `pair start --tunnel`, `pair rotate --tunnel`, `pair restart --tunnel`, and
  `pair url --tunnel` rotate the quick tunnel the same way. `--tunnel` selects
  the cloudflared surface unless `--remote` is set.
- After the URL appears, DNS and `/health` checks stop after 15 seconds and the
  command continues. Human mode prints `[ocproxy]` progress while the tunnel starts.
- The dashboard can start, stop, and rotate a tunnel. A stopped tunnel does not
  return its previous URL.
- `tunnel url` and `pair url` print a quick-tunnel URL only while cloudflared is
  running, so a stopped process does not keep advertising the previous hostname.
- Named tunnels keep their hostname. `tunnel rotate` refuses them; clear the named
  tunnel first with `ocproxy tunnel clear`.
- Named tunnels: create-if-missing, self-heal credentials on new machines (suffix + DNS rewrite).
- Fresh `data/run/cloudflared.yml` written every start with correct ingress.
- Refuse named-tunnel start when cloudflared not logged in; print recovery.
- DNS route creation + error 1033 handling.

## Tailscale

- `packages/core/src/expose` also provides a tailscale exposure mode: detect the
  binary, read `tailscale ip -4`, bind or `tailscale serve` the proxy so two
  devices on the same tailnet reach each other with no public tunnel.
- `pair --serve` and the Tailscale dashboard page point serve at the current port.
  If serve already points at a different port, pairing refreshes that target.
- A missing `tailscale` binary is unavailable rather than a crash, so local
  pairing still works.
