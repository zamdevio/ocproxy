# Free-lane impersonator (S1, 2026-12-09)

Durable map: [`../systems/impersonation.md`](../systems/impersonation.md).

- Measured a real CLI request against ours (both sniffed locally): headers
  were close, but the gate scores the body — nothing agent-shaped means
  `FreeUsageLimitError` 429 even with perfect header parity.
- `ocproxy capture` now imports the local OpenCode CLI identity offline
  (reads `opencode.db` read-only, picks the active oauth credential, records
  authorization/org/project/UA through the secrets-split path). No live
  capture session needed.
- The free lane ports the legacy impostor's body tricks: captured harness
  prompt first (model block re-pointed), CLI tool roster merged
  (`tools_mode`), forced streaming upstream with usage in stream, SSE
  aggregation for stream:false callers, ses_ hint reuse / per-caller
  rotation, template retry on 400/403, `/zen/v1` endpoint, no ocproxy
  headers leaked upstream.
- Verified live: `big-pickle` streams 200 twice in a row through the proxy;
  stream:false returns an aggregated completion with usage.
