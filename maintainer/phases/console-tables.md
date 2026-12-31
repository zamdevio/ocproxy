# Phase — Shared console tables

**Status: SHIPPED 2026-12-31.** Receipt: [`../shipped/console-tables.md`](../shipped/console-tables.md). Routing pages still draw their own tables.
Nodes, Providers, Tokens, and Policies overflow sideways, row actions wrap, and
each page scrolls a different way. The API Tokens table still forces a page-level
horizontal scrollbar. Failover is a settings form, not a table.

This stays proposed until storage, usage reads, and the dashboard cache land.
Do not start it while those tracks are open.

## Goal

One table component for every list page. Columns stay inside the page width.
Rows page instead of growing a second scrollbar. The next page loads from the
server when the user reaches it.

## Rules

- Shared table: header, row, empty state, and action cell. Pages pass columns.
- No page-level horizontal scroll for the table body. Long values truncate with
  the full value on hover or in the row detail.
- Pagination presets per page, plus a custom items-per-page input.
- Changing page or page size fetches that batch. Do not load the whole list and
  slice it in the browser once a list can grow.
- Create and edit stay in the existing forms or dialogs. Failover gets a real
  create/edit form if the control surface grows past the current enable and
  retry fields.
- Both themes. Keyboard focus stays on the pager.

## Pages

Routing first: API Tokens, Providers, Nodes, Failover, Policies, Egress.
Then the other list pages that already draw a table: Sessions, Usage, Models,
Inspector, Service logs.

## Slices

- **Slice 0 — table + pager.** Shared component, presets, custom page size.
  Tokens is the first consumer. The tokens API accepts `limit` and `offset` (or
  a cursor) and returns the total.
- **Slice 1 — Routing tables.** Providers, Nodes, Policies, Egress. Same pager.
- **Slice 2 — Failover.** Table of the current failover settings and targets if
  the data is a list; otherwise keep the form and match the table page chrome.
- **Slice 3 — remaining lists.** Sessions, Usage, Models, Inspector, logs.

Each slice includes a browser pass at desktop and a narrow width.

## Not doing

- A new visual language.
- Client-only paging of a fully downloaded list when the server can page.
- Mobile layout for every page. That is [`console-layout.md`](./console-layout.md).

## Deferred (2026-12-31)

- Overview tables (traffic by token, provider share, busiest token errors)
  join in slice 3 if they still hand-roll their markup.
