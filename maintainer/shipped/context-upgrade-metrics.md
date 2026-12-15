# Context management, upgrade, peer throttling, metrics

## Context + upgrade

- `packages/proxy/src/context.ts`: heuristic token estimator, budget from
  `context.max_tokens` or `upstream.context_window - reserve - margin`, and four
  strategies (passthrough, drop-tool-results, trim-oldest, truncate-middle) with
  a final content-truncation fallback that enforces the budget. Unit-tested.
- Per-client override via `client.context`; audit records the strategy and
  before/after token estimate.
- `ocproxy context show|set|reset`.
- `ocproxy upgrade` checks the latest GitHub release, reports up-to-date or
  update instructions, and handles a repo with no releases yet.
- Central `VERSION` in `packages/core/src/version.ts`.

## Peer-aware throttling + metrics

- Server adapters stamp `x-ocproxy-peer` from the real socket (Bun requestIP,
  Node remoteAddress) and overwrite any client-supplied value.
- Dashboard login backoff is per peer now (5 failures → 30 s), not global.
- `/metrics` (session-protected, `ui.metrics: true`) exposes Prometheus text
  counters from the usage rollups.
- Verified: 5 bad logins → 401, 6th → 429; metrics served a valid exposition.
