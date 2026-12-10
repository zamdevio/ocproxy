# Tunnels

- Quick tunnels default (random `*.trycloudflare.com`).
- Named tunnels: create-if-missing, self-heal credentials on new machines (suffix + DNS rewrite).
- Fresh `data/run/cloudflared.yml` written every start with correct ingress.
- Refuse named-tunnel start when cloudflared not logged in; print recovery.
- DNS route creation + error 1033 handling.

## Tailscale

- `packages/core/src/expose` also provides a tailscale exposure mode: detect the
  binary, read `tailscale ip -4`, bind or `tailscale serve` the proxy so two
  devices on the same tailnet reach each other with no public tunnel.
