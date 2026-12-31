# Dashboard page cache — receipt

**Status: SHIPPED 2026-12-31.** Page payloads persist across console navigations via the shared TanStack Query page cache (`['page', view]` key). Refresh + auto-refresh still update the cache. Policy already used `usePageQuery`; every other monitor and routing page now does too.

## What landed

- **Monitor slice 1** — Overview, Usage, Inspector traces, Logs stream all use `usePageQuery('view', apiFn)` with `staleTime: 30_000` / `gcTime: 30 * 60_000`. Revisiting a page after navigation keeps the last payload; `Refresh` or the 30s timer still fetches fresh data. Failed refetches keep the cached page and toast the error.
- **Routing slice 2** — Providers, Models, Nodes, Failover, Context, Egress pages converted to `usePageQuery` in this same pass.
- **Cache utility** — `apps/web/src/lib/cache.ts` retains `rememberPage` / `recallPage` for pages that need `sessionStorage` fallback (Tunnel, Tailscale, Settings, Config, Backup).
- **Invalidate hooks** — `usePageQuery` returns `invalidate`; every write that changes a page’s data calls `invalidate()` so the next revisit fetches fresh.
- **No skeleton on revisit** — `loading = isLoading && !data` ensures a filled cached page never remounts a skeleton.

## What was already there

- Policies page already used `usePageQuery('policies', …)` from the TanStack client (`staleTime: 30s, gcTime: 30min`).

## Notes

- The first load of a page after a cold start still fetches from the server (the cache only helps the second visit, as designed).
- Query keys stay `['page', view]` with a second key only when a page has two independent payloads (Models rich vs mesh).
- Mock mode continues working unchanged.
