# Phase — Console tweaks: blocked-surface UX, settings layout, autosave

**Status: DONE 2026-12-31** (commit `87c04f2`; receipt below). From `temp/tweaks.md` (raw request kept there).
Slots after `usage-read.md` in the work order, before `console-compact.md`.
One track, small slices, same gate (`docs/maintainer/README.md` gate between
pieces of work).

## Current state (verified 2026-12-31)

- `dashboardBlocked` in `apps/cli/src/commands/ui.ts` returns 403
  `{"error":"dashboard is not exposed on this surface"}` for `/`, `/login`,
  `/api/*`, `/assets/*` when `ui.expose` / `ui.expose_tailscale` /
  `ui.expose_cloudflared` turn the dashboard off on a remote surface.
- `apps/web/src/api/client.ts` `apiRequest` maps every non-401 failure to a thrown
  `Error(message)` — pages catch and toast it. Only network-level failure dispatches
  `ocp:offline` (the `ConnectionBanner` full-screen card in
  `apps/web/src/components/ConnectionBanner.tsx`, already surface-aware in its copy).
- `POST /api/settings` → `control/settings.ts` `updateSettings` validates and
  returns the full fresh `SettingsView` (verified in `apps/cli/src/control/settings.ts`
  — the store write ends with `return getSettings(ctx)`), so autosave refresh is free.
- `Settings.tsx` today: one `<form>` holds Network & Session (port, host, TTLs,
  timezone, tools mode, harness prompt, autostart, revoke, metrics, expose toggles)
  with Save Settings at the bottom; CORS / Inspector / Disk / Retention are separate
  cards that already autosave.

## Slice 0 — blocked-surface as a real error page

**Server.** In the 403 branch, include a stable machine marker so the client can
distinguish it from any other 403: `{"error":"dashboard is not exposed on this
surface","code":"dashboard_not_exposed"}` (additive; existing error bodies are
unchanged). Keep the message identical.

**Client (`api/client.ts`).** On 403 with `code === 'dashboard_not_exposed'`:
dispatch `ocp:blocked` (a new window event mirroring `ocp:offline`) and throw a typed
`DashboardBlockedError` so callers that do catch still work.

**Client (`ConnectionBanner.tsx` or a sibling `BlockedBanner`).** Listen for
`ocp:blocked`; render the same full-screen card as offline, surface-aware:

- Tunnel host → "The dashboard is not exposed on this tunnel". Steps: open the local
  URL (`http://127.0.0.1:7410`) from this machine → Settings → enable **Dashboard on
  public tunnels**; or from a terminal:
  `ocproxy config set ui.expose_cloudflared true` (and `service restart` note if
  needed — verify whether hot reload applies).
- Tailnet host → same shape for **Dashboard on tailscale** / `ui.expose_tailscale`.
- Always show that the data plane (`/v1/*`) still answers on this surface.
- Poll `GET /api/status` every 4 s like the offline card; when the block clears,
  remove the card and reload so the session resumes.

The card covers navigation (fixed inset), satisfying "the user can't navigate
around — the server won't respond anyway".

**Tests.** Unit: `apiRequest` maps the marked 403 to the event + typed error; pages
toasting it still work. Browser live check on a sandbox home: flip
`ui.expose_cloudflared` off locally, load the dashboard through the tunnel URL, see
the card, re-enable, card clears.

## Slice 1 — expose toggles are safe on public surfaces

`Settings.tsx`: when `useLocalControl()` says the surface is remote, the three
expose toggles (`expose`, `expose_tailscale`, `expose_cloudflared`) get one of:

- default: disabled with `title` reason ("Local surface only — turning this off here
  could lock you out of the dashboard"), matching existing `LOCAL_ONLY_REASON` use; or
- allowed-but-confirmed: clicking opens a `ConfirmDialog` (isDanger) that spells out
  the lock-out risk and requires "I understand, turn it off". Choose one behavior for
  all three toggles; default to disabled-with-reason, and the confirm dialog only if
  the remote user also has a working local session (unknown → disabled).

Also on remote surfaces, hide the "Start ocproxy on login" toggle (already local-only).

**Tests.** Unit: Settings renders disabled toggles when local is false; confirm
dialog path renders when enabled. Live check on the tunnel surface.

## Slice 2 — Save Settings moves up, scoped to Network & Session

`Settings.tsx` restructure:

- Card 1 "Network & Session": header row carries **Save** (btn-primary, top-right,
  next to the title) instead of a bottom button; body holds only port, host, idle /
  remote / absolute session TTLs, and timezone. The form's `onInput` dirty flag and
  Save apply only to these fields (`handleSave` drops `tools_mode` — it moves out).
- Card 2 "Free lane" (new, directly below): Global tools mode select + Free-lane
  harness prompt toggle, both autosaving on change via the `saveSwitch` pattern
  (tools mode autosaves with `api.saveSettings({ tools_mode })`; the response
  refreshes `settings` state from the returned `SettingsView`).
- The remaining toggles (metrics, revoke on unexpose, expose toggles, autostart)
  stay in a "General" card (or keep their current card) and already autosave —
  verify each refreshes state from the server response rather than leaving
  `dirty` set. Save Settings no longer mentions them.
- Deep links from other pages (`#/settings#retention` etc., planned with the
  console phases) keep working since sections are stable cards with ids.

**Tests.** `Settings.chrome.test.ts`: Save sits in the Network & Session header;
editing tools mode autosaves (no Save click); `updateSettings` response refreshes
the form. Help/docs touch: `docs/dashboard.md` settings section wording.

## Done when

- A blocked surface shows the guide card, not a toast; the guide names the exact
  toggle and the local command; the card clears when exposure is restored.
- Expose toggles cannot be flipped off from a public surface without an explicit
  confirmation (or are disabled there).
- Save applies to Network & Session only; tools mode and harness prompt autosave;
  every other control autosaves and refreshes from the server response.
- Full gate green; primary instance restarted atomically on the new bundle.

## Receipt — DONE 2026-12-31 (`87c04f2`)

- Server: 403 body carries `code: 'dashboard_not_exposed'`; message unchanged.
- `api/client.ts`: marked 403 → `DashboardBlockedError` + `ocp:blocked` event.
- `ConnectionBanner`: full-screen blocked card, surface-aware (tunnel / tailnet
  copy), names the exact Settings toggles and the `ocproxy config set` command,
  notes `/v1/*` still answers, polls every 4 s and clears when exposure returns.
  Verified live by dispatching `ocp:blocked` on the sandbox dashboard.
- Settings: expose toggles open a lock-out ConfirmDialog when turned off from a
  remote session (`saveExpose`); local saves directly.
- Settings cards: Network & Session (Save at top, port/host/TTLs only),
  Free lane (tools mode autosave + harness toggle), General (remaining toggles).
- Found and fixed during verification: `POST /api/settings` returns
  `{ok, settings}` — the client now unwraps `settings` before applying it
  (`applySettings`), so every autosave refreshes the form from the server object.
- Gate: biome clean, tsc ×4 clean, 95 core / 139 proxy / 458 CLI / 50 web tests,
  build + smoke-artifact 14/14. Sandbox verified blocked card, data-plane
  pass-through while blocked, and tools-mode autosave round trip.
