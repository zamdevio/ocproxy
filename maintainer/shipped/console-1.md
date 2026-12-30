# Console slice 1 — configuration parity

Dashboard bugs from BUG-004 and BUG-014–025 landed first. This slice then
closes the remaining CLI / API / dashboard gaps.

- Settings form includes `ui.expose`. `ocproxy settings show|set` uses
  `control/settings.ts`.
- Sessions page can revoke every dashboard session (local-only).
- Dashboard token mint, set, and clear go through `control/pair.ts`.
- Tunnel create-and-use is one action. Cloudflared install is a local-only
  presence check with the same hint as the CLI.
- Tunnel list/create and Tailscale serve reset live in their control modules.
- Schema 6 drops unused `nodes`, `expose`, `ui.port`, and `proxy_token`.
  `/api/expose` is gone.
- Host-level dashboard controls stay visible and disabled on remote surfaces.
- Parity table: [`../systems/dashboard.md`](../systems/dashboard.md).

**Verified live** with the rebuilt CLI on an isolated `OCPROXY_HOME` (port 17421):
`settings show|set --expose`, `GET/POST /api/settings`, pair token set and DELETE clear,
`POST /api/sessions/revoke-all`, `/api/expose` 404, tunnel create with a missing name,
and `/api/tunnel/install`. The served dashboard bundle includes the new Settings,
Pairing, Sessions, and Tunnel copy. Browser click-through was not available in this
session.
