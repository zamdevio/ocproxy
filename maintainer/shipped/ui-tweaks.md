# Shipped: UI/UX tweaks T1–T5

Shipped in dependency order: T1 → T2 → T4 → T3 → T5. The other agent's uncommitted T2 draft in
`apps/web/src/pages/Settings.tsx` was preserved and completed (the clear-traces button had no
confirmation dialog yet and `/api/storage` did not expose `trace_cap`).

- **T1 — `?section=` deep links**: `apps/web/src/lib/sectionLink.ts` builds `#/view?section=x`
  (appends `&section=` when query params exist, keeps URL state after visit, supports legacy
  `#/settings#anchor` bookmarks). `App.tsx` retries scrolling while a lazy view loads. Inspector
  Manage → Settings inspector, Usage Manage → Settings usage, Pairing Manage exposure → Settings
  general, Settings has section quick-nav, and legacy anchors are gone.
- **T2 — Inspector capture block**: `Settings.tsx` consolidates `storage.inspector.enabled`,
  `storage.inspector.trace_cap` (blank = `null` disables the count cap), inspector retention, and a
  confirmed `Clear traces` action in one block. `/api/storage` now returns `inspector_trace_cap`;
  mock storage matches.
- **T3 — Usage settings block**: Settings has a dedicated Usage block under Inspector capture with
  `storage.retention.usage` and confirmed `Clear usage`; the general Retention card now covers
  only logs and audit. The Usage page has a Manage button to `?section=usage`, an Avg TTFB label
  (time to first provider response), and ranked DataTable sections.
- **T4 — Config edit redirects**: `configSection()` maps config keys to their Settings/Pairing
  section; Config's "Edit on …" redirects through `sectionHref()` while token/provider `?item=`
  deep links stay intact. Added `free-lane`, `cors`, and `dashboard-token` anchors.
- **T5 — Pairing mint surface chooser**: `/api/pair/status` reports `expose`, `expose_tailscale`,
  and `expose_cloudflared`. The bottom-left mint dialog offers Local / Tailnet / Tunnel buttons,
  disables surfaces that are off or have no URL, reuses one pairing nonce across all surface links,
  and keeps all available QR codes mounted (memoized `QrSvg`) while the dialog is open. Generated
  dashboard tokens now show in their own shown-once dialog.

Tests: 76 web tests, plus CLI storage and pairing status tests. Typecheck, biome, knip, madge,
expgov, and builds clean.
