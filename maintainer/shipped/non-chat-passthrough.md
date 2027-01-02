# Shipped — Non-chat pass-through and attachment safety

**Shipped 2026-12-31.** Commits `298bb32`, `374dafe`, `4ef29cc` (after `v0.5.0`, part of v0.6.0).

## What landed

### A — Chat-only translation gate (`packages/proxy/src/routing.ts`)
- `isChatEndpoint(pathname)`: only `/chat/completions`, `/v1/messages`, and the
  Gemini `:generateContent` / `:streamGenerateContent` / `:countTokens` actions
  enter format selection. Unit-tested (7 cases incl. query-string stripping).
- In `handler.ts`, `chatRoute` is computed at route resolution; non-chat routes
  force `formatSelection = { kind: 'native' }`, skipping probes entirely —
  no format-probe requirement, no `no usable provider format` 400 for media.
- Free-lane reshaping, context budgeting, and tool shaping are gated on
  `chatRoute`, so embeddings/media payloads are never touched as conversations.

### B — Upstream resolution for raw / multipart routes
- `?model=<provider>:<model>` query fallback for bodies with no JSON model
  (mirrors the Gemini URL-model convention).
- With multiple upstreams and no selection, the first configured upstream
  serves the route (`resolveUpstream` names[0] fallback, now covered by tests).
- A client with no usable upstream on a non-chat route gets
  `400 This route needs a provider selection` instead of the misleading
  `Model not found in any configured provider`.

### C — Native body integrity
- Integration tests prove byte-for-byte forwarding on bypassed routes:
  embeddings JSON (string identical), multipart image edits (binary identical,
  `content-type` preserved), binary audio, and an unknown future path.
- Auth/base-URL rewrite only; no JSON re-serialization, no `applyContext`,
  no `buildFreeBody`, no `sanitizeMessages`, no `applyToolShape`.

### D — Translation-loss visibility
- Every converting request emits one audit `translation` event to
  `logs/proxy.jsonl`: drop names capped at 16 plus `+N more`. Nothing echoes
  into client responses.

## Verification
- Proxy: 159 tests pass (was 155). CLI: 489 pass. Web build unaffected.
- Biome 433 files, knip, madge (no cycles), tsc ×4 workspaces: clean.
- Acceptance from the phase doc: met on both native and convert-configured
  upstreams; multipart preserves `content-type` and bytes with a forced
  upstream.

## Later follow-up (v0.6.0 checklist)
- Chat-IR field mapping landed after this receipt: `response_format` ↔ Gemini
  `responseMimeType`/`responseSchema`, `seed`, `presence_penalty`,
  `frequency_penalty`, `n` ↔ `candidateCount`, `top_k` (Anthropic/Gemini), and
  Gemini `toolConfig` ↔ `tool_choice`. Truly unmappable fields stay in
  `dropped` (logprobs, modalities/audio, prediction, store/service tier,
  metadata, cachedContent/safetySettings/labels, server tools, attachments).
- WebSocket realtime protocols remain out of scope (handler is HTTP-only).
