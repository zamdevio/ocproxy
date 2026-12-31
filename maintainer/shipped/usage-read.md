# Usage read for API tokens (v0.5.1)

Shipped 2026-12-31. Design in [`../phases/usage-read.md`](../phases/usage-read.md).

- New token scope `usage` alongside `proxy`; a token can hold either or both.
  `ocproxy token add NAME --scopes usage` mints a read-only usage token.
  `token update --scopes proxy,usage` works the same way.
- `GET /v1/usage?since=7d` on the data plane, authenticated with
  `Authorization: Bearer <token>`. Requires the `usage` scope.
  Response: `{ since, window_ms, totals, byClient, byUpstream, days, series }`
  for the calling token's own rows only. `parseSince` supports `m/h/d/w`,
  default 7 days.
- Scope boundaries enforced on both sides: a `proxy` token gets 403
  `token lacks the usage scope` on `/v1/usage`; a `usage`-only token gets 403
  `token lacks the proxy scope` on the proxy data plane.
- `readUsage` gained an optional `{ client }` filter, applied in SQL in the
  state DB (`requests WHERE client = ?`) and in the JSONL fallback reader, so
  totals, per-client, per-provider, and the daily series all agree.
- `/api/usage` (dashboard session route) and `/metrics` are unchanged.
- Tests: `packages/proxy/src/usage-api.test.ts` (own-rows filter, 403 on
  proxy token, 401 missing token, usage token refused on the proxy, 405 POST),
  plus updated help snapshots for `token add`/`token update`.
- Docs: `docs/endpoints.md` (data-plane row), `docs/guides/tokens.md`
  (scopes description), CLI help text.
