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

Next free ID: **BUG-056**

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

### BUG-056 — Replay of an oversized captured body failed with a raw JSON error
- **Found:** 2026-12-30 · `apps/cli/src/inspector/replay.ts`, `packages/proxy/src/handler.ts`
- **Severity:** medium
- **Reproduced:** yes (user report, v0.4.0)
- **Repro:** send a free-lane request whose JSON body exceeds 32 KB; the inspector
  stored a truncated preview, and Replay failed with `captured body is truncated or
  not valid JSON`.
- **Notes:** fixed 2026-12-31 — JSON request bodies up to 256 KB (`REPLAY_BODY_LIMIT`)
  are stored whole; larger ones keep the preview and Replay reports "too large to
  store whole". Verify on the next replay of a real trace, then move to shipped.

