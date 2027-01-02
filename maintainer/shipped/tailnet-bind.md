# Shipped: direct tailnet-IP bind

The last open Tailscale item is implemented: direct tailnet access binds the
current tailnet IPv4 address only, never `0.0.0.0`.

- **Bind target** — `pair start --widen` and POST `/api/tailscale {action:'widen'}`
  resolve `tailscale ip -4` and persist that tailnet IP in `host`; when Tailscale
  is unavailable they return `tailscale-unavailable` / HTTP 400 instead of
  falling back to all interfaces. `--widen` is now declared in pair help.
- **Loopback companion** — a specific non-loopback bind (tailnet IP or LAN IP)
  also opens a loopback listener on the same port, so local control, the local
  dashboard, cloudflared, and Tailscale serve keep working while LAN interfaces
  stay closed. Loopback and wildcard binds remain single-listener.
- **Re-auth drift** — tailnet-IP binds are treated as dynamic: service start,
  `pair start --remote tailscale`, and `tailscale on` refresh a changed IP
  (updating config and restarting when running); status/API/Tailscale UI flag a
  stale bind and offer refresh. If Tailscale is down, service start falls back
  to loopback with `tailscale-direct` so the local install stays usable.
- **Pairing** — `pair start --remote tailscale` publishes Tailscale serve at
  the current port; direct `http://<tailnet-ip>:<port>` links are shown only
  when the proxy is actually bound to that address (or a wildcard).
- **Dashboard** — Tailscale page binds the current tailnet IP (not 0.0.0.0),
  explains the loopback companion, and flags stale tailnet IPs; Settings copy
  matches.
- Tests: `tailnet.test.ts`, `control/widen.test.ts` (tailnet target + refresh +
  narrow), `control/tailscale.test.ts` (stale state), `api/tailscale.test.ts`
  (widen endpoint), `server.listen.test.ts` (dual listener).
