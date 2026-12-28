# Tunnel hostname, zone, and route preview (2026-12-28)

Phases: [`../phases/tunnel.md`](../phases/tunnel.md),
[`../phases/dashboard-sessions.md`](../phases/dashboard-sessions.md).

- **API access without setup.** `cloudflare-api.ts` parses the `ARGO TUNNEL TOKEN` in
  `~/.cloudflared/cert.pem` and calls `/zones/{id}`, `/zones`, and
  `/zones/{id}/dns_records?name=` read-only. Never logged; errors carry Cloudflare's
  message only.
- **Zone check.** `useTunnel` refuses a hostname outside the login zone before saving.
  cloudflared would otherwise create `host.zone`. No token → `ok: null`, saved.
- **Preview.** `previewTunnelRoute` → `create | unchanged | overwrite | blocked | unknown`,
  existing A/AAAA/CNAME records, target `<id>.cfargotunnel.com`.
- **Route.** `routeTunnelDns` refuses `blocked`, skips `unchanged`, needs `force` for
  `overwrite` and for cloudflared's conflict error (was: silent retry with
  `--overwrite-dns`).
- **Switch revoke.** `replacedTunnelHost(previous, next)`; CLI via loopback
  `POST /api/sessions/revoke-host` (or filters `sessions.json` when the service is down),
  dashboard via `SessionHook.revokeHost`.
- **Surfaces.** CLI `tunnel route --dry-run`, `zone` / `sessions` rows on `use` / `create
  --use` / `clear`; dashboard Preview route panel, switch confirm, API `preview` action.

**Verified live** with the global CLI (isolated home, real cert, no DNS writes):
out-of-zone hostname refused; `oc.zamdev.dev` on its own tunnel → `unchanged`, on another
tunnel → `overwrite` and plain `route` refused; free name → `create`. Session on the
tunnel host 401 after `tunnel use`, local 200; dashboard `use` from quick revoked the
`*.trycloudflare.com` session.

Tests: `tunnel-hostname.test.ts` (fake API: token parse, create/unchanged/overwrite/
blocked/no-token, use refuses + reports, switch host rules, offline revoke),
`dashboard-sessions.test.ts` (host patterns).
