# Phase — Non-chat pass-through and attachment safety (proposed)

**Status: DONE 2026-12-31.** (receipt: ../shipped/non-chat-passthrough.md) Follow-up to the shipped protocol translation
phase ([`../shipped/protocol-translation.md`](../shipped/protocol-translation.md)).
Translation closes the OpenAI / Anthropic / Gemini *chat* triangle; this phase
makes sure every other traffic type passes through untouched instead of being
rewritten or rejected by it.

## Problem

`routeProtocol` in `packages/proxy/src/handler.ts` maps every `/v1/*` path to
`'openai'`, and the conversion gate at `handler.ts:836` only checks
`formatSelection.kind === 'convert' && json`. That means non-chat JSON endpoints
(`/v1/images/*`, `/v1/videos/*`, `/v1/audio/*`, `/v1/embeddings`, ...) on a
convert route get decoded through the chat IR and rewritten into
`/v1/chat/completions` — silent corruption of video/voice/image requests.

Non-JSON bodies (multipart uploads, binary audio/video) avoid translation
because `json` stays `null`, but they still fail upstream resolution when a
client has multiple upstreams: `requestedModel` comes only from `json.model`,
so `resolveUpstream` returns null and the request dies with 400
"Model not found in any configured upstream".

Inline media inside chat JSON is intentionally re-wrapped by translation
(Anthropic `source.base64` ↔ OpenAI `image_url` ↔ Gemini `inlineData`); bytes
are preserved, but video/audio/PDF parts are dropped with a `dropped` label.
Native routes must never touch the body at all.

## Model types and what they need

| Traffic | Protocol | Needs translation? | Required behavior |
|---------|----------|--------------------|-------------------|
| Chat / reasoning / "decision" models | OpenAI Chat Completions, Anthropic Messages, Gemini generateContent | Yes — already implemented | Existing IR + StreamEvent codecs |
| Inline images in chat | Same three chat protocols | Yes — envelope only, bytes verbatim | Already implemented |
| Video generation / video understanding endpoints | Provider-specific (`/v1/videos/*`, `:generateVideo`, ...) | No | Raw byte pass-through |
| Voice / TTS / transcription / realtime (`/v1/audio/*`, `realtime`) | Provider-specific (often multipart/WebSocket) | No | Raw byte pass-through |
| Image generation / edit (`/v1/images/*`) | Provider-specific (multipart/JSON) | No | Raw byte pass-through |
| Embeddings / rerank / batch / files | Provider-specific | No | Raw byte pass-through |

Non-chat models do not need translation codecs — they need **protection from**
the chat translation layer.

## Work order

### A — Chat-only translation gate
Only run `selectFormat`, `encodeRequest`/`decodeRequest`, and response codecs on
actual chat endpoints:
- OpenAI: `/chat/completions`
- Anthropic: `/v1/messages`
- Gemini: `:generateContent`, `:streamGenerateContent`

Everything else bypasses format selection and probes entirely: preserve the
client's path and raw body, rewrite only auth headers and the base URL. Add a
shared `isChatEndpoint(protocol, pathname)` helper with unit tests.

### B — Upstream resolution for raw / multipart routes
When the body has no JSON `model`, resolve the upstream from (in order): explicit
`<upstream>:` prefix in the path or URL model, a forced upstream path segment,
or a configured default upstream/model. Return a clear 400 naming the missing
selection rather than "Model not found". Cover multipart audio/video/image
uploads in integration tests with a fake upstream.

### C — Native body integrity
On native routes (`formatSelection.kind === 'native'`) and on all bypassed
non-chat routes, forward `bodyBytes` unchanged — no JSON re-serialization,
no `applyContext`, no `buildFreeBody`, no `sanitizeMessages`, no `applyToolShape`.
Add integration tests asserting byte-for-byte equality of the forwarded body,
including unknown media parts and binary attachments.

### D — Make translation losses visible
`dropped` currently only feeds `estimateRequestTokens` (`+1` token per entry).
Log/audit translation drops on converted requests (bounded count or sampled)
so unsupported fields and media parts are diagnosable. Do not echo them into
client responses.

## Acceptance
- `/v1/videos/*`, `/v1/images/*`, `/v1/audio/*`, `/v1/embeddings` reach the
  upstream on their original path with byte-identical bodies, on both native and
  convert-configured upstreams, with no format probe required.
- Multipart uploads with no JSON model work with a forced upstream and preserve
  the original `content-type` and bytes.
- All 507 existing tests stay green; new unit + integration tests cover A–D.

## Out of scope
- Additional field mappings in the chat IR (`response_format` ↔
  `responseMimeType`/`responseSchema`, `toolConfig` ↔ `tool_choice`,
  `thinkingConfig` ↔ `thinking.budget_tokens`, `seed`, `cache_control`,
  `safetySettings`, `groundingMetadata`). Those are lossy extras on chat routes,
  tracked separately; none are silently lost today — all are labelled in
  `dropped`.
- WebSocket realtime protocols (current handler is HTTP `Request`/`Response`
  only).
