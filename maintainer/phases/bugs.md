# Bugs

Open defects in code that has already landed. Small features, tweaks, decisions, and
cleanup live in [`checklist.md`](./checklist.md); multi-slice work lives in its own phase
doc ([`README.md`](./README.md)).

## How to use

1. Found a real bug you are not fixing right now? Add an entry under its area with the
   next free ID. IDs are never reused.
2. **blocker** and **high** entries gate the next release. Fix them before any `v*` tag.
   **medium** and **low** ride along with related work or wait for a cleanup pass.
3. Every fix lands with a regression test that fails on the old code.
4. When fixed, delete the entry and add a one-line note to
   [`../shipped/README.md`](../shipped/README.md).
5. If an entry grows into a multi-slice project, move it to its own phase doc and leave
   nothing behind here.

Entries marked **reproduced** were observed running against an isolated home or a fake
upstream. The rest were confirmed by reading the code.

Next free ID: **BUG-058**

```markdown
### BUG-NNN — short title
- **Found:** YYYY-MM-DD · where (file / surface)
- **Severity:** blocker | high | medium | low
- **Repro:** …
- **Notes:** cause and the expected fix
- **Related:** phase doc / checklist item (if any)
```

---

## Routing and translation

### BUG-057 — Truncated 200 streams pass through silently; no failover
- **Found:** 2026-12-31 · `packages/proxy/src/handler.ts:1592-1608`, `packages/proxy/src/failover.ts:17`
- **Severity:** medium
- **Repro:** run a local mock provider (`Bun.serve` fake upstream, as in
  `packages/proxy/src/integration.test.ts`) that answers `200 text/event-stream`
  and ends the body before the terminal event (`finish_reason` / `data: [DONE]`
  for OpenAI, `message_stop` for Anthropic, a final `finishReason` for Gemini)
  or with an empty stream. Send the same-protocol request through `/v1` and
  observe the client receive `200` with an incomplete stream while the proxy
  logs only `event: request, status: 200` and never `failover`.
- **Notes:** same-protocol traffic is a raw byte pass-through, so nothing checks
  the stream reached a terminal event. `shouldFailOver` only walks on `429`,
  `>=500`, network errors, and timeouts; a `200` that dies mid-body is terminal.
  Options: **(a)** detect a missing terminal event on pass-through and translated
  streams, emit a protocol-appropriate synthetic error/terminal frame ([DONE] +
  error / `message_stop` / finishReason), audit a stream warning, and mark the
  trace truncated; **(b)** hold a stream until the first content event/terminal
  (bounded timeout) so an empty or early-dying `200` can still fail over before
  bytes are committed — transparent retry after partial output is impossible;
  **(c)** optional buffered strict retry at latency cost. Start with (a);
  (b) covers empty-stream `200`s only.
- **Related:** Failover UI note in [`checklist.md`](./checklist.md) (Dashboard).
  Observed 2026-12-31 on `opencode-go` → `glm-5.3-flash` through the named
  tunnel (fast `200`s, turns ended mid-batch).

### BUG-041 — Mesh failover hop drops Anthropic headers
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:1085`
- **Severity:** low
- **Repro:** the failover hop calls `forwardHeaders(req, 'openai')` for every route.
- **Notes:** pass `route.protocol` like the first hop.

## Inspector

### BUG-054 — Avg latency is unlabeled TTFB
- **Found:** 2026-12-30 · `packages/proxy/src/handler.ts:1423`, Overview and Usage pages
- **Severity:** low
- **Repro:** a streamed completion can run for many seconds after the first event;
  Overview still averages the time until the provider response started.
- **Notes:** that measurement is the right one ([D5](./checklist.md)). The cards say
  "Avg Latency" / "average", so it reads like full request time. Label it time to
  first response.

### BUG-044 — Inspector misses Gemini details and leaks empty media folders
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:1310`, `packages/proxy/src/inspector.ts`
- **Severity:** low
- **Repro:** Gemini traces have no prompt, no media, and `streaming: false`; the reply
  parser in `Inspector.tsx` does not read Gemini parts.
- **Notes:** Gemini traces still miss prompt, media, and stream details. Empty media
  folders are gone: `captureRequestMedia` creates a folder only on first write.


