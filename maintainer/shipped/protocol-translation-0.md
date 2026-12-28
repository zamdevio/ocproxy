# Protocol translation — slice 0: credential hygiene and wire routing (2026-12-29)

Phase: [`../phases/protocol-translation.md`](../phases/protocol-translation.md).

- **Wire on adapters.** `UpstreamAdapter.wire: Wire` (`'openai' | 'anthropic' | 'google'`,
  exported from `packages/proxy/src/upstreams/types.ts`). `anthropic` → `anthropic`,
  `google` → `google`, all other types → `openai`.
- **One header builder.** `forwardHeaders(req, wire)` in
  `packages/proxy/src/forward-headers.ts` replaces all four ad-hoc header copies
  (main attempt, failover candidates, and both mesh hops). It strips `HOP_BY_HOP`,
  `content-length`, `authorization`, `x-api-key`, and `x-goog-api-key`, and keeps
  `anthropic-version` / `anthropic-beta` only on the `anthropic` wire. `applyAuth`
  (or the node bearer) runs after it.
- **Routing.** `routeProtocol` and `routeUpstreamPath` classify `/v1/messages` and
  `/v1/messages/count_tokens` as `anthropic`, including `<upstream>/v1/messages`.
- **Mismatch guard.** Until slice 2 lands, client protocol ≠ upstream wire returns
  `400 {error: 'protocol mismatch', client, upstream_wire, hint}` instead of
  forwarding a body to the wrong wire.
- **Verified:** 3 `forwardHeaders` unit tests, 2 new integration cases (header
  hygiene on an Anthropic upstream and `/v1/messages` routing), plus lint, knip,
  madge, expgov, typecheck, and 438 unit tests.
