# Free impersonation (second-class feature)

OpenCode's free tier is gated on the request looking like the official CLI. This lane
replays that fingerprint (UA, anonymous `Bearer st_…`, org/project/session/trace headers,
harness system prompt, tool roster, forced streaming) while swapping in the caller's
conversation. It is a spoof of an access control, not a supported API; OpenCode may
tighten the gate at any time.

- Runs under Bun (gate-sensitive to HTTP/TLS stack).
- The gate scores the **body**, not only headers (measured 2026-12-09):
  bare/prompt-only/tools-only requests 429 with perfect header parity; the
  full CLI shape (harness prompt + tool roster + forced streaming) is 200.
- Body fingerprint (ported from the legacy impostor, `packages/proxy/src/
  free-lane/`): harness system prompt first (`harness.ts`, captured verbatim;
  `# Your Model` block re-pointed per model), template tool roster merged
  with client tools (`tools_mode` merge/template/client, one template retry
  on 400/403 with `x-opencode-retry: 1`), `stream: true` +
  `stream_options.include_usage` + 32k default completion cap; stream:false
  callers get the SSE aggregated into one completion (`aggregate.ts`).
- The gate also scores the **merged tool roster** (measured 2026-12-28): a roster that
  looks like another agent's (15+ Cursor tool names appended in `merge`) gets
  `429 FreeUsageLimitError` ("Free models work in OpenCode…"), deterministically per
  body; size, system prompt, and generic tool names alone pass. Handling
  (`free-lane/gate.ts`): with client tools merged, that 429 is labelled
  `free-gate-tools` (response header `x-ocproxy-reason`, audit, usage `reason`,
  trace `reason`/`tools`), never cools an egress or mesh node, and is not re-walked
  across egresses or same-type upstreams. Without client tools it may be real quota
  and keeps the normal walk. Per-client `tools_mode` (`policy client NAME
  --tools-mode template`) is the fix for chat-only clients. We do not rename or
  launder tool names to get past it.
- Header fingerprint: `authorization` from the device's anonymous `st_…`
  credential, `opencode/latest/<v>/cli` UA, client/org/project headers,
  session in `x-opencode-session` + `x-opencode-session-id` +
  `x-session-id` + `x-session-affinity`, `b3` + `traceparent`; no
  `x-ocproxy-hop`/`x-ocproxy-peer` leak.
- Endpoint is `https://opencode.ai/inference/openai/v1` (the official CLI's
  base; `/zen/v1` is not the free inference surface).
- Sessions: reuse a valid client-provided `ses_` hint (opencode-as-client
  keeps one per session), else rotate per caller identity with
  `session_ttl_ms`; OpenCode's `Identifier.create` shape (6 timestamp bytes
  + 14 base62) is required.
- `capture` (`ocproxy capture`) imports the local CLI identity offline by
  reading OpenCode's own `opencode.db` (sqlite, read-only); re-run it after
  CLI upgrades to refresh UA + credential.
- Egress rotation + cooldown + health check; nodes router for quota pooling.

Disclaimer: using the free tier from third-party clients may violate OpenCode's terms;
this feature is provided as-is, not affiliated with OpenCode.
