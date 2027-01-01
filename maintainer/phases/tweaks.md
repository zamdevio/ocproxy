# Tweaks — console hardening, settings layout, autosave

Pulled from the 2026-12-31 request; plan doc: plan folded into [`../shipped/console.md`](../shipped/console.md) (Tweaks 2026-12-31).

1. **Blocked-dashboard error page.** When the server answers
   `{"error":"dashboard is not exposed on this surface"}` (403 from `dashboardBlocked`),
   the API layer treats it like the server-down dialog, not a toast: `Shell` shows the
   same full-screen recovery card (`ConnectionBanner`-style) titled for the blocked
   surface, and a custom guide page explains how to enable the surface (Settings →
   Dashboard on public tunnels / tailscale, from a local browser, or
   `ocproxy config set ui.expose_cloudflared true` / `ui.expose_tailscale`).
2. **Expose toggle safety on public surfaces.** The "Dashboard on public tunnels",
   "Dashboard on tailscale", and "Dashboard on cloudflared" toggles cannot be turned
   off from a public surface: disable them with the reason, or allow with an explicit
   exploit-confirmation dialog warning that the user may lock themselves out.
3. **Save Settings → top of Network & Session only.** Move the Save button from the
   bottom of the form to the section header area (top), scoped to Network & Session:
   port, host, dashboard session times (idle/remote/absolute cap), and timezone.
4. **Tools section split + autosave.** Move Global tools mode and Free-lane harness
   prompt into their own section below Network & Session with a clean title
   ("Free lane"). Global tools mode and harness prompt autosave on change; the
   returned full settings object refreshes the form (server already returns the
   full `SettingsView` from `updateSettings`).
5. **Autosave everywhere else.** Remaining toggles (metrics, revoke on unexpose,
   expose toggles, autostart, CORS card, inspector capture, retention dropdowns)
   already autosave — keep them out of the Save button; verify each refreshes from
   the server response.
