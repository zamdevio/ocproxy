# Protocol translation — two-mode architecture

**Landed 2026-12-29** (slice 0 + main design + hardening: `4673f59`, `dc30aed`,
`12b019e`; 507/507 tests passing). Any client protocol against any provider wire:
Claude Code (Anthropic Messages) runs on `opencode-free`, `opencode-go`, or any
OpenAI-compatible provider; OpenAI-speaking clients run on an Anthropic provider.
Same-protocol traffic stays a byte pass-through. The hardening pass came out of a
vidagent smoke matrix (mock gemini/anthropic/openai upstreams, isolated home,
port 7491, full 6-cell client×upstream matrix + probe + stream checks).

Durable maps: [`../systems/upstreams.md`](../systems/upstreams.md),
[`../systems/impersonation.md`](../systems/impersonation.md).

## Design

- **Scope: Anthropic Messages ⇄ OpenAI Chat Completions**; Gemini followed in the
  hardening pass. Requests convert directly (`anthropicToOpenai`, `openaiToAnthropic`,
  plus the Gemini codec). Responses go through a neutral `StreamEvent` union: one
  decoder per wire (JSON + SSE → events), one encoder per client protocol
  (events → SSE or JSON).
- **Policy runs on OpenAI shape.** Rules, context budgeting, and free-lane shaping
  read `json.messages`; an Anthropic client converts right after provider resolution,
  an OpenAI client bound for an Anthropic provider converts just before the send.
- **Three tiers of provider** (formalized in
  [`../phases/provider-presets.md`](../phases/provider-presets.md)): generic wire,
  curated data, dedicated handler.
- **`wire` on adapters** (`openai | anthropic | google`) with one header builder
  (`forwardHeaders(req, wire)`) replacing all four ad-hoc header copies; strips
  hop-by-hop, `content-length`, `authorization`, `x-api-key`, `x-goog-api-key`;
  keeps `anthropic-version` / `anthropic-beta` only on the `anthropic` wire.
- **Routing:** `routeProtocol` and `routeUpstreamPath` classify `/v1/messages` (and
  `count_tokens`) as `anthropic`, including `<provider>/v1/messages`.
- **Declared-and-probed formats:** `untested | passed | failed` per provider format;
  `provider probe` (including `--all`) earns formats with a real 1-token call;
  tokens inherit effective formats; converted requests use the target format's
  path and auth.
- **Mismatch guard:** client protocol ≠ upstream wire returns
  `400 {error: 'protocol mismatch', client, upstream_wire, hint}` instead of
  forwarding a body to the wrong wire.

## Hardening fixes (A–F)

- **A — encode(gemini) dropped `contents`** (silent data loss, any non-gemini client
  → gemini upstream). IR with messages now encodes to a gemini body with `contents`
  and `generationConfig.maxOutputTokens`.
- **B — decode(gemini) didn't lift `model` from the URL** into the IR
  (`models/<id>:generateContent`); now lifted.
- **C — gemini route auth accepted only Bearer.** `x-goog-api-key` and `?key=` now
  authenticate on `/gemini/*`; token extraction is route-agnostic.
- **D — `stream: true` ignored on converted routes.** Streaming intent propagates,
  upstream SSE translates through the StreamEvent union back as client SSE; a
  streaming mock upstream joined the test harness.
- **E — type naming:** the wire format is `gemini`, the provider type is `google`;
  the parser and help make the mapping clear.
- **F — `provider add --formats` silently downgraded** probe verdicts; `add` now
  honors `type:probe` pass-through and `--formats` is in both `add` and `set` help.

## What shipped

- Event model, Anthropic→OpenAI request conversion, wire codecs (`c8f5f4d`).
- Two-mode translation with Gemini wire codec and request IR (`dc30aed`).
- Module regroup into `api/` and `upstream/` directories (`9b04b4b`).
- Format probes and translation probes on the dashboard (`486388d`).
- Stream translation as chunks arrive (BUG-032), CORS allowlist for SDK headers
  (BUG-040), per-field output-token caps (BUG-038), conversion target choice
  (BUG-039), model globs (BUG-037), catalog parsing (BUG-035), id-prefix routing
  (BUG-034), free-lane shaping after translation (BUG-033), Gemini stream chunk
  emission (BUG-031), URL-model prefix stripping (BUG-030), cross-format path/auth
  (BUG-029), probe verdict retention (BUG-028), catalog credential ownership
  (BUG-049-era), URL-model policy (BUG-007).

## Not doing

- The OpenAI Responses API (Codex CLI) as a fourth wire — separate phase if asked.
- Rewriting `StreamEvent` translation semantics further; see
  the shipped receipt [`non-chat-passthrough.md`](./non-chat-passthrough.md) for
  non-chat protection.
