# Phase — Remote dashboard session hygiene

**Status: DONE (2026-12-28)**, including the `tunnel use` revoke. Triggered by a 2026-12-28 report: after `tunnel stop` →
`tunnel start`, `https://oc.zamdev.dev` opened the dashboard with no login, token, or
pairing.

Receipts: [`../shipped/auth.md`](../shipped/auth.md), [`../shipped/pairing.md`](../shipped/pairing.md).

## What was verified (not a bypass)

Probed `https://oc.zamdev.dev` with no cookie right after `tunnel start` (named mode):

| Request | Result |
|---------|--------|
| `GET /`, `/metrics`, `/assets/` | 302 → `/login` |
| `GET /api/session`, `/api/config`, `/api/sessions` | 401 |
| `GET /?pair=bogus`, `/?token=bogus` | 302 → `/login` |
| `GET /openai/v1/models` (no token) | 401 |
| `POST /api/pair/mint`, `/api/sessions/revoke-all` | 403 (remote) |

The browser got in because it **already held a valid session cookie**:

- Sessions persist to `state/sessions.json` and survive service, tunnel, and machine
  restarts (`commands/ui.ts`, `loadSessions`).
- This machine's config: `ui.session_ttl_ms = 86400000` (24 h sliding),
  `ui.session_max = 10`. Absolute cap is `ttl × 8`, so **8 days** with regular use.
- A **named tunnel keeps the same hostname**, so the host-scoped cookie still matches.
  With quick tunnels every restart was a new `*.trycloudflare.com` host. The old cookie
  never applied, so it *looked* like the tunnel enforced login on restart. That is the
  "it was better before" difference.
- `sessions list` showed 10 live sessions on 2026-12-28, the oldest from 2026-12-23,
  all labelled only by user agent, with no surface/host recorded.

Working as designed, but the design gives no signal for "this browser is still signed
in to your public hostname" and no lifecycle hook tied to exposure changes.

## Scope

1. **Record the surface per session.** At creation store host + surface
   (`local` / `tailscale` / `cloudflared` / `outside`, from `remoteSurface`).
   `sessions list` and the dashboard Sessions page show it.
2. **Per-surface lifetime.** Optional `ui.session_ttl_remote_ms` (and absolute cap)
   for sessions created on a public surface, defaulting shorter than local, e.g. 12 h
   sliding / 3 days absolute. Local sessions keep today's behavior.
3. **Exposure-change hook (opt-in).** `tunnel stop`, `tunnel use` (hostname change),
   and `tailscale off` can revoke sessions bound to that surface:
   `--revoke-sessions`, or config `ui.revoke_on_unexpose: true`.
4. **Make the existing kill switch obvious.** `tunnel stop` / `tailscale off` print a
   hint when remote sessions exist: `3 remote sessions still valid — ocproxy sessions
   revoke all`.
5. **Absolute cap is explicit.** Replace the hidden `ttl × 8` with
   `ui.session_max_age_ms` (default keeps today's value so nothing changes on upgrade).

## Not doing

- Changing the default local-session lifetime.
- Device binding / IP pinning of cookies (breaks mobile + tunnels, weak signal).
- Auto-revoking on every tunnel restart by default (would log out phones on every
  `service restart`).

## Affected

- `apps/cli/src/commands/ui.ts` — `Session` gains `surface`/`host`; TTL selection;
  revoke-by-surface on the loopback control route.
- `apps/cli/src/session-control.ts` — revoke by surface.
- `apps/cli/src/commands/sessions.ts`, `tunnel.ts`, `tailscale.ts` — hints and
  `--revoke-sessions`.
- `packages/core/src/config.ts` — new optional `ui.*` keys (schema change, defaults
  preserve behavior).
- `apps/web` Sessions page — surface column.
- Docs: `docs/guides/pairing.md` (session lifetime section).

## Compatibility

Old `sessions.json` rows have no surface. Treat them as `unknown`, show them as such,
and apply the local TTL so nobody is logged out on upgrade.

## Testing

- Unit: session created via tunnel host gets `surface: cloudflared` and the remote TTL;
  legacy rows load as `unknown`.
- Unit: revoke-by-surface removes only matching sessions; loopback-only.
- Manual: pair via `oc.zamdev.dev`, `tunnel stop --revoke-sessions`, `tunnel start`
  → `/` redirects to `/login`.

## Done when (implementation)

- `sessions list` shows where each session was created.
- Remote sessions can have a shorter lifetime than local ones.
- Turning exposure off can (opt-in) end that surface's sessions, and always says how many
  are still valid.

## Done

- `dashboard-sessions.ts` holds policy: surface type, lifetime, expiry, revoke scopes.
  `ui.ts` keeps the session map and records `surface` + `host` at creation
  (`remoteSurface(req) ?? 'local'`). Legacy rows load as `unknown`.
- Lifetime: `ui.session_ttl_ms` (default 12 h sliding), `ui.session_ttl_remote_ms`
  for tailscale/cloudflared/outside (defaults to the local value — opt-in),
  `ui.session_max_age_ms` (defaults to sliding × 8, today's behavior). The cookie
  `maxAge` follows the surface TTL.
- Revoke scopes: `remote` (tailscale + cloudflared + outside), or one surface.
  `unknown` rows match every scope, since they may have come from a public host.
  `local` is never a scope. Loopback route `POST /api/sessions/revoke-surface`.
- `sessions list` shows surface/host; `sessions revoke all|remote|cloudflared|tailscale|outside|<id>`.
- `tunnel stop` and `tailscale off` take `--revoke-sessions` (or `ui.revoke_on_unexpose`);
  without it they print `N sessions still valid` with the revoke command.
- Dashboard: Sessions page surface column + "Revoke remote"; Cloudflared "End tunnel
  sessions on stop"; Tailscale off option. The API returns `sessions: {revoked|still_valid}`.
- Tests: `dashboard-sessions.test.ts`. Live: tunnel-host session got `cloudflared`, a
  scoped revoke 401'd it while the local session stayed 200.

## Open work

- ~~`tunnel use` revoke~~ — done: `use` / `set` / `clear` / `create --use` that change
  the tunnel or hostname revoke sessions on the previous host (`*.trycloudflare.com`
  when leaving quick). By host, not surface: local and tailnet sessions stay. Loopback
  `POST /api/sessions/revoke-host`; `sessions.json` is filtered when the service is down.
- Shorter remote defaults: decided opt-in for now so nobody gets logged out on upgrade.
- `revoke_on_unexpose` is one switch for both surfaces; per-surface defaults only if asked.
