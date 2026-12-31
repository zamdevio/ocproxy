# Phase — Dashboard page cache

**Status: DONE 2026-12-31.** Receipt: [`../shipped/dashboard-cache.md`](../shipped/dashboard-cache.md). Stop remounting every console page into a skeleton.
Reuse the last successful payload while navigating, and keep Refresh plus the 30s
auto-refresh as the way to fetch again.

## Why this is its own phase

Overview, Usage, Providers, Tokens, and most other pages still do
`useState` + `useEffect` + `if (loading && !data) skeleton`. Leaving a page throws the
data away. Coming back looks like a cold load even when the backend answers in tens of
milliseconds.

Policies already does the right thing: `usePageQuery('policies', …)` on the shared
TanStack client (`staleTime` 30s, `gcTime` 30min). `usePageRefresh` invalidates that
key. This phase extends that one path to every page. It does not invent a second cache.

This does **not** fix a slow first Overview load. Cache only helps the second visit.

## Goal

Navigating Monitor → Routing → back to Overview shows the last Overview immediately.
Refresh still refetches. A failed refetch keeps the cached page and toasts the error.

## Rules

- One cache: `apps/web/src/lib/cache.ts` + `usePageQuery`. No per-page `sessionStorage`
  copies unless a page already needs them.
- Skeleton only when there is no cached data for that view.
- Soft refresh never replaces a filled page with a skeleton.
- Query keys stay `['page', view]`, plus a second key only when a page has two
  independent payloads (Models rich vs mesh).
- Writes invalidate the pages they change (token create → tokens + overview).
- Mock mode keeps working.

## Slices

- **Slice 0 — inventory.** Table of every view: current loader, skeleton condition,
  APIs, writes that should invalidate it. Land the table in this file.
- **Slice 1 — Monitor.** Overview, Inspector, Logs, Usage.
- **Slice 2 — Routing.** Tokens, Providers, Models, Nodes, Failover, Policies (already
  cached; confirm invalidate on write), Context.
- **Slice 3 — Access / Exposure / System.** Sessions, Pairing, Playground, Tunnel,
  Tailscale, Settings, Config, Backup, Egress.

Each slice: pages keep showing cached data on revisit, Refresh still updates, full
local CI gate green.

## Parallel safety

Owns `apps/web/src/pages/**`, `usePageQuery.ts`, `lib/cache.ts`. Do not run at the same
time as [`sweep.md`](./sweep.md) or [`console-compact.md`](./console-compact.md) on the
same pages. Storage can run in parallel; it does not touch these loaders.

## Not doing

- Prefetching every page on login.
- Persisting dashboard payloads to disk.
- Changing API shapes. That stays in the sweep.
