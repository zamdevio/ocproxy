# Console tables — receipt

**Status: SHIPPED 2026-12-31.** One shared table and pager for every dashboard
list page. Phase plan: [`../phases/console-tables.md`](../phases/console-tables.md).

## What landed

- **Shared components** — `apps/web/src/components/DataTable.tsx` exports
  `DataTable` (column model, truncated cells with hover titles, right-aligned
  numeric/action columns, optional row highlight) and `Pager` (Prev/Next, page
  counter, `10/25/50/100` presets plus a custom rows-per-page input clamped to
  `1..1000`). Page size default is 25.
- **Slice 0 — Tokens** — `GET /api/tokens` accepts `limit` and `offset` and
  returns `total` plus `node_link_total`, filtering out mesh node tokens on the
  server. The page fetches a batch per page/page-size instead of receiving the
  whole list; deleting the last row on a page clamps back to the last populated
  page.
- **Slice 1 — Routing tables** — Providers, Nodes, Policies (tokens/providers/
  nodes tabs), and Egress render through `DataTable`; Providers, Nodes, Policies
  and Egress page their lists (client slicing because those payloads are small
  fixed config lists; Tokens is the server-paged path).
- **Slice 2 — Failover** — kept as the parameter form (only enable + retries);
  page chrome matches the table pages.
- **Slice 3 — Remaining lists** — Sessions (dashboard + node sessions), Usage
  (by token / by provider), Overview traffic-by-token, ContextOverrides,
  PolicyRules, and the Nodes minted-links table all use `DataTable`.
- **Tests** — `apps/web/src/components/dataTable.test.ts` pins the shared
  component API, the tokens paging contract, and asserts no page hand-rolls a
  `<table>`.

## Notes

- Every table scrolls inside its own container (`overflow-x-auto` around a
  `table-fixed` table), so there is no page-level horizontal scrollbar; long
  values truncate with the full value on `title`.
- Client slicing is kept only for config lists that the API returns in full
  (providers, nodes, policies, egress, sessions list, usage aggregates). Tokens
  is server-backed; the remaining pages already receive their whole payload.
