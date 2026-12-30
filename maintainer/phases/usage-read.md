# Phase — Usage read for API tokens

**Status: PROPOSED 2026-12-30.** Do this after storage. It is a data-plane read
API, not a dashboard change.

## Why

`/api/usage` and `/metrics` need a dashboard session. An API token can only call
the proxy (`proxy` scope). A script or another app cannot read ocproxy's own
usage with the same Bearer token style clients already use.

Multiple providers do not change this. Usage is recorded on this machine after
the request, keyed by token name and provider. The read API reports that local
rollup. It does not call each provider's billing API.

## Fit

Keep `/metrics` as the Prometheus scrape, still session-protected unless a later
decision opens it.

Add `GET /v1/usage` on the data plane:

- Auth: `Authorization: Bearer <API token>`
- New scope: `usage`. A `proxy` token cannot read usage.
- Default: the token sees only its own requests.
- Optional later: a token allowed to read every client, still not the dashboard.

Query window matches the dashboard: `since` such as `7d`, default 7 days.
Response is JSON totals, by provider, and by day. No bodies, no inspector traces.

`/api/usage` stays the dashboard session route.

## Not doing

- Letting a `proxy` token read usage.
- Exposing inspector bodies through this API.
- Replacing `/metrics`.
