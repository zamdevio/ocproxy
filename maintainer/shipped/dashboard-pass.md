# Phase — Dashboard pass: toasts, timezone, overview, chrome, models

**Status: DONE 2026-12-30.** This pass ran before the remaining storage
SQLite slices. Console-controls already landed. Icon-only Refresh stays in
[`console-compact.md`](../phases/console-compact.md); this phase only changed the Tokens
and Providers row actions named below. Next storage work is slice 4.

## Why this is its own phase

Settings toasts stack without a cap. Overview charts are hard to read, the
provider list is unsorted and unbounded, and Traffic by token / Managed services
do not share a height. Dates say UTC on Overview and local time everywhere else.
Logout and theme sit apart from any machine identity. Tokens and Providers still
use a strip of text actions. Models details blur the page, and Try in Playground
does not carry the provider or model. The playground token is a normal listed
token. None of that belongs inside storage slice 4.

## Global tools mode

`tools_mode` is the free-lane tool roster rule, not a general proxy switch.

OpenCode's free models reject some client tool lists. The global setting decides
how a request's tools combine with the OpenCode roster:

- `merge` (default): add the caller's tools to the OpenCode roster. A roster that
  looks like another agent can get `429` with `x-ocproxy-reason: free-gate-tools`.
- `template`: send the OpenCode template roster and drop the caller's tools.
- `client`: send only the caller's tools.

A token's own tools mode overrides the global value. Paid providers do not use
this gate.

## Slices

- **Slice 0 — toasts.** At most 3 toasts. A new toast drops the oldest. Close
  still removes one toast.
- **Slice 1 — tools mode copy.** Settings explains the three modes in one short
  paragraph under Global tools mode.
- **Slice 2 — timezone.** `ui.timezone` is an IANA zone or unset. Unset means the
  browser's local zone. Settings lists UTC first, then Local, then other zones.
  One formatter reads that setting. Overview day labels, token expiry, sessions,
  inspector times, and the other dashboard dates use it. Usage files stay keyed
  by UTC day; the chart label follows the chosen zone for the displayed clock,
  and the day buckets stay the stored UTC days until a later usage rewrite.
- **Slice 3 — overview.** Traffic over time becomes a labeled bar chart with
  request and error counts, including empty days. Provider share uses the same
  chart language, sorts providers by request count, and caps the list to the
  traffic card height, scrolling inside. Empty or low usage keeps the two cards
  the same height. Traffic by token sorts by request count and links to Usage.
  Provider share links to Usage as well. Traffic by token may stay tall; Managed
  services keeps its own card. Add an Errors card only if the current KPI row
  does not already show the error rate. Add a short "top errors" or recent
  inspector strip only when that data is already on the Overview payload.
- **Slice 4 — header profile.** Move Logout out of the sidebar. The header gets
  a profile control with the machine hostname, Appearance (System, Light, Dark),
  Logout, and a few facts already on `/api/status`: version, bind, and port.
  Sidebar Logout goes away. Ctrl+K stays.
- **Slice 5 — Tokens and Providers rows.** Page actions sit on the right of the
  header. Test becomes an icon with `aria-label`. Edit and Rotate stay visible.
  Disable, Delete/Remove, and History go in a 3-dot menu. Built-in providers keep
  no Delete.
- **Slice 6 — Models and playground.** Models shows the cached catalog first and
  refreshes in the background so the empty skeleton is not the common path. The
  details drawer dims the page and does not blur it. Try in Playground opens
  `#/playground?playground=true&provider=<name>&model=<id>`. Playground selects that model. The
  dashboard uses a hidden playground credential for this. `ocproxy token list`
  and the API Tokens page omit it. The dashboard creates it when missing and can
  rotate it. The raw token is not written into the URL.

## Verification

- Slice 0: a fourth toast removes the first. Three remain.
- Slice 1: Settings shows the tools-mode explanation.
- Slice 2: changing the zone changes a displayed timestamp. Unset follows the
  browser zone. UTC is the first option.
- Slice 3: Overview cards keep matching heights with traffic and with no traffic.
  Lists are ordered by request count.
- Slice 4: Logout is in the header menu. System/Light/Dark work. Sidebar has no
  Logout.
- Slice 5: Tokens and Providers rows show Edit, Rotate or Test, and a 3-dot menu.
- Slice 6: Try in Playground opens the named model. The playground token is
  absent from token list on CLI and dashboard.

## Not doing

- Rewriting usage files from UTC days to local days in this phase.
- Showing the playground token value in the token tables.
- Folding console-compact's Refresh icon into this phase.
