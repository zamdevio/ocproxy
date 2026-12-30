# Phase — Console controls and config safety

**Status: PROPOSED 2026-12-30.** Schema writes are guarded
([receipt](../shipped/schema-guard.md)). This phase is the dashboard follow-up:
quieter chrome, config keys that open the real editor, and toggles that save
themselves.

## Why this is its own phase

The Config page can show a hand-edited `schema_version` the CLI then refuses to
load. Raw `clients.*` and `upstreams.*` keys are also edited as JSON on that page,
while Tokens and Providers already have the real forms. Settings still uses
checkboxes and a Save button for switches that are already boolean. Header and
sidebar both expose Command Menu and theme. None of that belongs inside storage
retention or the icon-button pass.

## Metrics

**Collect Prometheus Metrics** turns on `GET /metrics` on the daemon port. The body
is Prometheus text built from the last 7 days of usage rollups: request count,
errors, bytes in, bytes out, and requests per provider.

Nothing inside ocproxy scrapes that endpoint. Overview and the Usage page already
read the same rollups through `/api/usage`. The switch is for an external scraper
(Prometheus, Grafana Agent, or a curl from a signed-in session). `/metrics` still
requires a dashboard session, so a stock Prometheus job cannot scrape it with only
the URL. Leave the switch on only if something outside ocproxy is reading it.

## Slices

- **Slice 0 — chrome.** Remove Command Menu from the header. Ctrl+K still opens it.
  Remove the sidebar Light/Dark buttons and the sidebar Cmds button. The header
  theme control stays. Logout stays in the sidebar.
- **Slice 1 — config deep links.** `clients.<name>.*` and `upstreams.<name>.*` on
  the Config page are read-only. Each group gets an Edit action that opens
  `#/tokens?item=<name>` or `#/providers?item=<name>`. The destination opens that
  item when it exists, skips when it does not, then drops `item` from the address
  bar. Secrets stay hidden.
- **Slice 2 — toggles.** Replace checkboxes with toggles across the dashboard.
  Settings switches save on change, stay disabled until the server responds, and
  roll back if the write fails. Remove Save Settings for those switches. Port,
  host, and other typed fields keep an explicit save.

## Verification

- Slice 0: desktop and mobile, both themes. Ctrl+K still opens the command menu.
- Slice 1: Edit opens the named token or provider. A missing name leaves the list
  page and clears the query. Reload does not reopen the item.
- Slice 2: a toggle writes once, ignores a second click while pending, and returns
  to the previous value when the API rejects it.

## Not doing

- Letting the Config page edit `schema_version` again.
- Making `/metrics` public. That is a separate auth decision.
