# Free lane — impersonator and gate rejections

Two pieces of work, merged from `free-lane.md` (S1, 2026-12-09) and
`free-lane-gate.md` (2026-12-28).

Durable map: [`../systems/impersonation.md`](../systems/impersonation.md).

## Impersonator (S1, 2026-12-09)

- Measured a real CLI request against ours (both sniffed locally): headers
  were close, but the gate scores the body — nothing agent-shaped means
  `FreeUsageLimitError` 429 even with perfect header parity.
- `ocproxy capture` imports the local OpenCode CLI identity offline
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

## Gate rejections (2026-12-28)

Some clients got `429 FreeUsageLimitError` on `opencode-free` while the OpenCode CLI
and the dashboard playground kept working. The 429 was not quota — the gate scores the
**merged tool roster**. With `tools_mode: merge` the caller's tools are appended after
the CLI template, and a roster that looks like another agent's (Cursor's) is rejected;
count alone and the system prompt alone are not enough. A/B probes: up to 12 Cursor
tool names → 200, 15 and 18 Cursor tool names → 429; 18 generic foreign names → 200.
The exact rule is upstream-private and can change — treat it as a classifier, not a
threshold.

Shipped in `packages/proxy/src/free-lane/gate.ts`:

- A `429 FreeUsageLimitError` on a request with client tools merged is a gate
  rejection (`free-gate-tools`); without client tools it keeps today's meaning (may
  be real per-IP quota, so egress/failover still walk).
- Gate rejections stop the egress walk and same-type failover, set no egress
  cooldown, and mesh hops honor a node's `x-ocproxy-reason` (no node cooldown).
- Client sees the upstream body unchanged plus `x-ocproxy-reason: free-gate-tools`
  (exposed via CORS). Audit `warn` with the merged counts; usage `reason` +
  `rejected` totals (`ocproxy usage` "gate" column); trace `reason` + `tools`
  {total, client}; inspector "gate" badge, filter, and hint.
- Per-client `tools_mode` (`ocproxy policy client NAME --tools-mode
  merge|template|client|default`, Policies page select).
- Live probe through the repo build: plain 200; 18 Cursor tools in merge → 429
  labelled; same tools with client `tools_mode: template` → 200.

Scope 3 (cross-type fallback) was decided against on 2026-12-28.

## Not doing

- **Tool-name obfuscation / roster laundering** (renaming Cursor tools to OpenCode
  names, splitting rosters, padding to dodge the classifier). That is actively
  defeating OpenCode's abuse detection, an arms race the lane can't win, and it breaks
  client tool calls on the response side. Documented here so the idea isn't
  re-litigated.
- Retrying the same rejected body (it is deterministic; retries only add gate-visible
  traffic).
- Dropping client tools silently in `merge` mode: agentic clients (Cursor, Claude
  Code) would get answers that can't call their tools.
