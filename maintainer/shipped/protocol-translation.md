# Protocol translation — two-mode architecture (2026-12-29)

**Status: SHIPPED (2026-12-29).** Prior receipt:
[`protocol-translation-0`](./protocol-translation-0.md). The canonical two-mode design
below supersedes the older `wire_urls` plan in Decisions/slice 5.

Any client protocol against any upstream wire. Claude Code (Anthropic Messages) runs on
`opencode-free`, `opencode-go`, or any OpenAI-compatible upstream; OpenAI-speaking clients
(OpenCode, Cursor) run on an Anthropic upstream. Same-protocol traffic stays a byte
pass-through.

Durable maps: [`../systems/upstreams.md`](../systems/upstreams.md),
[`../systems/impersonation.md`](../systems/impersonation.md).

## Why

The data plane is a pass-through today. `routeProtocol` picks the client protocol from the
path; the adapter (`packages/proxy/src/upstreams/*`) only rewrites the URL and auth headers.
The body and the SSE stream go through untouched. Claude Code against `opencode-free`
therefore POSTs an Anthropic `/v1/messages` body to an OpenAI `/chat/completions` endpoint
and fails.

Already in place: client auth accepts `x-api-key` (`handler.ts` auth), and `serveModels`
answers `/models` in OpenAI, Anthropic, and Google shapes.

### Found while planning

- **Client credential leak.** Client headers are copied minus `HOP_BY_HOP` and
  `authorization`. A Claude Code client on `ANTHROPIC_API_KEY` sends the ocproxy client
  token as `x-api-key`; it reaches OpenAI-type upstreams (opencode included) unchanged.
  Verified 2026-12-28, there are **four** copy sites, not two: the main attempt and the
  failover candidate loop in `handler.ts` (both `req.headers.forEach` + `HOP_BY_HOP`), and
  both mesh hops (`nodeOnly` and `nodeBackends`, `new Headers(req.headers)`). The
  `anthropic` adapter only overwrites `x-api-key` when the upstream has an `api_key`, so a
  keyless Anthropic upstream forwards the client token even on the native wire. Same for
  `x-goog-api-key`.
- **`/v1/messages` is misrouted.** `routeProtocol` maps every `/v1/*` path to `openai`, so
  Claude Code with `ANTHROPIC_BASE_URL=http://127.0.0.1:7410` (it calls
  `/v1/messages?beta=true`) is treated as OpenAI. `routeUpstreamPath` has the same
  `second === 'v1'` rule.

## Decisions

Defaults chosen for this phase. Flip them here before starting.

1. **Scope: Anthropic Messages ⇄ OpenAI Chat Completions.** Gemini and the OpenAI
   Responses API (Codex CLI) are follow-up phases. The response event model below is
   built so they plug in without rework.
2. **Requests convert directly** (`anthropicToOpenai`, `openaiToAnthropic`). With two
   protocols a neutral request IR is overhead. **Responses go through events**: one
   decoder per wire (JSON + SSE → events), one encoder per client protocol (events →
   SSE or JSON). The stream state machines are the hard part; events let each side be
   written once.
3. **Policy runs on OpenAI shape.** Rules, context budgeting, and free-lane shaping
   already read `json.messages` as OpenAI chat. An Anthropic client is converted right
   after upstream resolution; an OpenAI client bound for an Anthropic upstream is
   converted last, just before the send. Anthropic → Anthropic stays untouched.
4. **Thinking.**
   - Anthropic client → OpenAI wire: `thinking.budget_tokens` → `reasoning_effort`
     (≤ 4096 `low`, ≤ 16384 `medium`, above `high`). Upstream `reasoning_content` /
     `reasoning` deltas become `thinking` blocks with a placeholder signature. Inbound
     `thinking` / `redacted_thinking` blocks are dropped (they only mean something to
     Anthropic).
   - OpenAI client → Anthropic wire: thinking is **not enabled** this phase.
     `reasoning_effort` is ignored and the audit says so. Signed-thinking round-trip
     needs a signature stash keyed by tool-call id — follow-up.
5. **Model mapping:** optional per-client `model_map` (ordered `[{ match: glob, model }]`),
   applied before the allow/deny check. Without it, Claude Code users set
   `ANTHROPIC_MODEL` / `ANTHROPIC_DEFAULT_HAIKU_MODEL` to real upstream ids.
6. **Free lane stays authoritative.** `opencode-free` is treated as an OpenAI-compatible
   provider; translation hands it an OpenAI body and its existing shaping (harness,
   `tools_mode`, forced stream, tool shapes) applies unchanged. For translated requests
   the response translator replaces the `freeLaneAggregate` branch.
7. **Native beats translated.** When an upstream also speaks the client's protocol at a
   configured URL (`wire_urls`, slice 5), the request passes through untranslated.
   Discovery is explicit (flag + known-provider hints + a verify call), not speculative
   probing.

## Shared shape (from how backup and tunnel-hostname landed)

- **Control modules, not handler code.** Anything the CLI and the dashboard both do
  (translation matrix, model map edits, wire URL edits, wire test) lives in
  `apps/cli/src/translation-control.ts`: no printing, no exit, throws `ControlError`.
  The CLI calls it through `controlOrFail` (sync or async work); the API maps
  `ControlError` to 400.
- **Dashboard routes in their own module.** New `/api/translation/*` routes go in
  `apps/cli/src/commands/translation-api.ts`, delegated by path prefix at the top of
  `handleApi` the way `/api/backup*` goes to `backup-api.ts`. `ui-api.ts` is about
  1.5k lines and only gains the delegation.
- **Dashboard parity per slice.** A CLI addition ships with its API route, the UI
  control, and a mock in `apps/web/src/api.ts` so the page can be checked with
  `VITE_USE_MOCK=true` and no daemon. New UI text uses the CLI's words (`token`, not
  `client`) so the dashboard configuration phase does not have to rename it again.
- **Docs and receipts the same way as backup:** user docs in `docs/` (never
  `apps/docs/content`, which is generated and gitignored), new guides registered in
  `docs/index.md` and `apps/docs/.vitepress/config.mts`, rows in `docs/cli.md`,
  `docs/endpoints.md`, `docs/dashboard.md`, help snapshots regenerated, phase status
  flipped, receipt plus a row in `shipped/README.md`.

## Canonical design — two modes (settled 2026-12-29)

This section is the stable spec for how formats are declared and converted. The old
`wire_urls` idea in "Decisions" and slice 5 is superseded: formats live under
`upstreams.<name>.formats`, and each `passed` entry is earned by a real probe call.
The core `StreamEvent` union (slice 1, committed in `c8f5f4d`) is the only conversion
pivot. Neither the CLI nor the dashboard ever configures a client↔upstream pair.

### Who declares what

- **Client format is detected from the mounted route, never from the payload and never
  from the token.** `routeProtocol(pathname)` in `packages/proxy/src/handler.ts` returns
  `openai` for `/openai/v1/*` and `/v1/*`, `anthropic` for `/anthropic/v1/*` and
  `/v1/messages*`, `google` for `/gemini/v1beta/*`, `/google/v1beta/*`, and `/v1beta/*`.
  `/<upstream>/<format>/*` forces an upstream in addition to the format. A token cannot
  declare a format; `clients.<name>.protocol` is legacy and ignored by the proxy.
- **Upstream format is declared and proven.** Each upstream declares `formats`, a list
  of `{ type, probe }` entries backed by real probe calls. `type` is one of
  `openai | anthropic | gemini`; `probe` is `untested | passed | failed`. An entry is
  `passed` only when `ocproxy upstream probe <name> --format <type>` (or the dashboard
  equivalent) sent a minimal completion in that format and got a valid response. A failed
  or untested format is never used. `wire_urls` is not used.

### Config shapes (config.json)

```jsonc
"upstreams": {
  "opencode-console": {
    "type": "opencode-console",
    "base_url": "https://opencode.ai/inference",
    "api_key": "...",
    "default_model": "claude-sonnet-4-5",
    "formats": [
      { "type": "openai",   "probe": "passed" },
      { "type": "anthropic","probe": "passed" },
      { "type": "gemini",   "probe": "untested" }
    ]
  }
},
"clients": {
  "claude-code": { "token_hash": "...", "upstreams": ["opencode-console"] }
}
```

- `formats` is optional and defaults to empty (`[]`), meaning no format has been proven
  and auto-conversion is off for that upstream until a probe passes.
- `default_model` is optional; the probe uses it when set, otherwise the configured
  catalog's first available model id, otherwise the built-in fallback for the upstream
  type. A `gemini` probe requires a model id (there is no safe default across providers)
  and fails with an actionable message if none can be determined.
- Tokens have **no format list**. A token scoped to upstream `U` inherits every
  `formats` entry on `U` whose `probe === 'passed'`. If `U` gains or loses a passed
  format, the effective set for its tokens changes immediately — nothing per token to
  maintain. `client.formats()` in `apps/cli/src/translation-control.ts` computes the
  inherited set from the current config; `TokenView.formats` in `apps/cli/src/token-control.ts`
  exposes it to the CLI and dashboard.

### Mode 1 — native multi-format upstream (pure routing)

When the client's route format is among the upstream's passed formats, ocproxy sends the
request natively in that format. No conversion happens; the body and stream are a
pass-through with only the adapter's URL/auth rewrite and `forwardHeaders` hygiene.
Example: `/anthropic/v1/messages` against `opencode-console` with
`{ type: 'anthropic', probe: 'passed' }` routes to OpenCode Console's native Anthropic
endpoint unchanged.

### Mode 2 — local auto-conversion (through the event union)

When the client's route format is **not** among the upstream's passed formats, but there
is one clear declared upstream format to target, ocproxy converts locally:

```
client request (clientFormat) ──▶ IR request ──▶ upstream request (targetFormat)
upstream response (targetFormat) ──▶ decode(format, raw) ──▶ StreamEvent[] ──▶ encode(clientFormat, events) ──▶ client response
```

The target format is derived, never configured per pair:

1. If the upstream has a single passed format `T`, `T` is the target.
2. If the upstream has exactly one passed format besides the client's format, that format
   is the target.
3. Otherwise (zero passed formats, or two+ ambiguous alternatives) the request is
   rejected with `400 { error: 'no usable upstream format', client_format, upstream,
   formats, hint: 'probe a format with ocproxy upstream probe ...' }`.

`packages/proxy/src/translate/` exposes the provider interface:

```ts
export type ClientFormat = 'openai' | 'anthropic' | 'google'; // 'gemini' on the wire
export type UpstreamFormat = ClientFormat;

interface ProviderCodec {
  decode(format: Format, raw: string, contentType?: string): StreamEvent[];
  encode(format: Format, events: StreamEvent[], opts: EncodeOptions): string;
}
export function decode(format: Format, raw: string, contentType?: string): StreamEvent[];
export function encode(format: Format, events: StreamEvent[], opts: EncodeOptions): string;
```

`decode(format, raw)` turns any declared wire into `StreamEvent[]`; `encode(format, events)`
turns `StreamEvent[]` into any declared wire. Adding a format means adding one codec pair,
not N×M converters. `translateResponse(from, to, ...)` in `index.ts` is `encode(to,
decode(from, raw))`. Request bodies use a neutral request IR (`decodeRequest(format, body)`
→ `CanonicalRequest` → `encodeRequest(format, ir)`) built on the existing
`anthropicToOpenai` mapping, so request conversion also avoids pair-wise converters.

### Probe mechanism

`ocproxy upstream probe NAME [--format openai|anthropic|gemini] [--model MODEL]`
(shared control `probeUpstreamFormat` in `apps/cli/src/translation-control.ts`, API
`POST /api/translation/probe`, dashboard button per format row):

1. Resolve the minimal request body and endpoint for the declared format:
   - `openai`: `POST <base>/chat/completions`, body `{ model, messages: [{role:'user',
     content:'ping'}], max_completion_tokens: 1, stream: false }`, `Authorization: Bearer <key>`.
   - `anthropic`: `POST <base>/v1/messages`, body `{ model, max_tokens: 1,
     messages: [{role:'user', content:'ping'}], stream: false }`, `x-api-key` +
     `anthropic-version: 2023-06-01`.
   - `gemini`: `POST <base>/v1beta/models/<model>:generateContent`, body
     `{ contents: [{role:'user', parts:[{text:'ping'}]}], generationConfig:
     { maxOutputTokens: 1 } }`, `x-goog-api-key`.
2. Decode the response with `decode(format, body, contentType)`. The probe **passes** only
   when the decoded events contain no `error` event, a `finish` event, and (for `openai` /
   `anthropic`) a `text` or `reasoning` delta or (for `gemini`) a `text` delta or candidate
   part. HTTP 4xx/5xx, empty or malformed bodies, and missing text all fail the probe.
3. Write `{ type, probe: 'passed' | 'failed' }` into `upstreams.<name>.formats` (replacing
   any prior entry for that format) and audit the result. A failed probe is recorded so
   the user sees what was tried. Changing `base_url`, `api_key`, or `type` resets all
   `formats` entries to `probe: 'untested'` — a proven format on an old endpoint is not
   proof for a new one.

### Mode precedence

For each request: `clientFormat = routeProtocol(pathname)` → look up the upstream's
`formats` → if `clientFormat` has `probe: 'passed'`, native route; else Mode 2 target
derivation → if a target exists, convert via the request IR and `StreamEvent[]`; else 400.
Client auth still checks the token and its upstream scopes first, so a token scoped to `U`
cannot reach other upstreams simply because `U` speaks more formats.

## Scope

### Slice 0 — Wire field, routing, header hygiene (ships alone)

- `UpstreamAdapter.wire: Wire` (`'openai' | 'anthropic' | 'google'`, exported from
  `upstreams/types.ts`). `anthropic` → `anthropic`, `google` → `google`, all other types
  → `openai`.
- `routeProtocol` / `routeUpstreamPath`: `/v1/messages` and `/v1/messages/count_tokens`
  (with or without an `/:upstream` prefix) are `anthropic`.
- **One header builder for all four sites.** `forwardHeaders(req, wire)` (in
  `packages/proxy/src/forward-headers.ts`, not in `handler.ts`) drops `HOP_BY_HOP`,
  `content-length`, `authorization`, `x-api-key`, and `x-goog-api-key`, and keeps
  `anthropic-version` / `anthropic-beta` only for the `anthropic` wire. The main attempt,
  the failover candidates, and both mesh hops call it, then `applyAuth` (or the node
  bearer). A test asserts the client token reaches neither a fake upstream nor a fake node
  on every path, keyless Anthropic upstream included.
- Until slice 2 lands: client protocol ≠ upstream wire → `400 {error: 'protocol
  mismatch', client, upstream_wire, hint}` instead of a garbage upstream call.
- **Ships alone, with its own receipt** (`shipped/protocol-translation-0.md`): it is a
  security fix and should not wait for the translator. This phase doc's status line names
  the slices that shipped.
- **Free-lane measurement** (manual, spaced, temp token, as in
  [`free-lane-gate.md`](./free-lane-gate.md)): a recorded Claude Code tool roster,
  hand-translated to OpenAI tools, against `big-pickle` in `merge`, `template`, and
  `client`. The result picks the documented `tools_mode` for Claude Code tokens. It
  does not block the phase.

### Slice 1 — `translate/` core (no handler changes)

New module `packages/proxy/src/translate/`. Files and their single responsibility:

| File | Owns |
|------|------|
| `events.ts` | `StreamEvent` union, `FinishReason`, SSE line reader shared by decoders |
| `request-anthropic-openai.ts` | `anthropicToOpenai(body, opts) → { body, dropped[] }` |
| `request-openai-anthropic.ts` | `openaiToAnthropic(body, opts) → { body, dropped[] }` (slice 3) |
| `openai-wire.ts` | decode OpenAI chat JSON / SSE → events; encode events → OpenAI JSON / SSE |
| `anthropic-wire.ts` | decode Anthropic JSON / SSE → events; encode events → Anthropic JSON / SSE |
| `errors.ts` | status + body mapping between wires |
| `index.ts` | `planTranslation(client, wire)`, `translateRequest`, `translateResponse` |

```ts
export type StreamEvent =
  | { type: 'start'; id: string; model: string; inputTokens?: number }
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string; signature?: string }
  | { type: 'tool_start'; index: number; id: string; name: string }
  | { type: 'tool_args'; index: number; delta: string }
  | { type: 'usage'; input?: number; output?: number; cacheRead?: number; cacheWrite?: number }
  | { type: 'finish'; reason: FinishReason; stopSequence?: string }
  | { type: 'error'; status: number; kind: ErrorKind; message: string };
```

`dropped[]` lists what the request lost (`cache_control`, `top_k`, server tools, …) and
goes to audit/trace, so a loss is visible.

**Anthropic → OpenAI request**

| Anthropic | OpenAI |
|-----------|--------|
| `system` (string or text blocks) | leading `role: 'system'` message |
| assistant `text` blocks | `content` string |
| assistant `tool_use {id, name, input}` | `tool_calls[{id, type:'function', function:{name, arguments: JSON.stringify(input)}}]` |
| user `tool_result {tool_use_id, content, is_error}` | `role: 'tool'` messages right after the assistant turn, before any user text from the same message; `is_error` prefixes `Error: ` |
| `image {source: base64 \| url}` | `image_url` (data URL for base64) |
| `document` (PDF) | dropped, listed in `dropped` |
| `thinking` / `redacted_thinking` blocks | dropped |
| `tools[{name, description, input_schema}]` | `tools[{type:'function', function:{name, description, parameters}}]` |
| server tools (`type` not `custom`/absent, e.g. `web_search_*`) | dropped, listed |
| `tool_choice` `auto` / `any` / `tool` / `none` | `auto` / `required` / `{type:'function', function:{name}}` / `none` |
| `tool_choice.disable_parallel_tool_use` | `parallel_tool_calls: false` |
| `max_tokens` | `max_tokens` (free lane re-maps to `max_completion_tokens`) |
| `stop_sequences` | `stop` (first 4; rest listed) |
| `temperature`, `top_p` | same |
| `top_k`, `cache_control`, `metadata` (except `user_id` → `user`) | dropped |
| `stream: true` | `stream: true`, `stream_options: {include_usage: true}` |

**OpenAI → events (decoder):** text deltas; `reasoning_content` or `reasoning` → `reasoning`;
`tool_calls` keyed by `index` — first chunk carries id/name, later chunks append
arguments, missing ids get a generated `toolu_` id, name-only first chunks are buffered
until args or finish. `finish_reason` `stop` / `length` / `tool_calls` / `content_filter` →
`end_turn` / `max_tokens` / `tool_use` / `refusal`. `usage` chunk → `usage`. A plain JSON
completion decodes to the same event sequence.

**Events → Anthropic (encoder):** strict order — `message_start` (usage `input_tokens`
estimated from the translated request with `estimateTokens`, corrected in
`message_delta`), then per block `content_block_start` / `content_block_delta` /
`content_block_stop` (a new block type closes the open one; thinking gets a
`signature_delta`), then `message_delta {stop_reason, stop_sequence, usage}`, then
`message_stop`. A mid-stream `error` event becomes `event: error`. JSON mode builds one
`message` object.

**Errors:** status → Anthropic `error.type`: 400 `invalid_request_error`, 401
`authentication_error`, 403 `permission_error`, 404 `not_found_error`, 413
`request_too_large`, 429 `rate_limit_error`, 529 `overloaded_error`, other 5xx
`api_error`. The upstream message text is kept. ocproxy's own errors (`sendJson`) are
wrapped the same way when the client protocol is `anthropic`.

### Slice 2 — Handler wiring (Anthropic client → OpenAI wire)

- After `resolveUpstream` (where `json.model` is rewritten today): if
  `planTranslation(route.protocol, adapter.wire)` says translate, convert the body. Set
  the adapter context's `protocol` to the wire and its `incomingPath` to the wire path
  (`/v1/messages` → `/v1/chat/completions`), and drop `?beta=true`.
- `model_map` applied right after the body parse, before the allow/deny check.
- `POST /v1/messages/count_tokens` with a non-Anthropic wire: answered locally,
  `{input_tokens}` from `estimateTokens` over the translated messages + tools. With an
  Anthropic wire: pass-through.
- Response: `captureUpstreamResponse` still records the upstream-native body; the client
  stream is `translateResponse(capture.body, …)` before `withRelease`. Upstream error
  bodies go through `errors.ts`. `content-type` is set by the encoder.
- Free lane: for translated requests, the `freeLaneAggregate` branch is replaced by the
  translator in JSON mode (upstream stays forced-stream).
- Trace: `translated: 'anthropic>openai'` and `dropped`. Inspector shows a badge. Audit
  `detail` names the dropped features.
- Failover is unchanged: candidates are already same-type, therefore same wire.
- Mesh: the node-only path forwards the client-protocol request untouched and the node
  translates. Nodes on an older version return the upstream's error.
- All logic stays in `translate/`; `handler.ts` (1.37k lines) only gains the call sites.
  `translate/` imports nothing from `handler.ts` (madge runs in CI).

### Slice 3 — OpenAI client → Anthropic wire

| OpenAI | Anthropic |
|--------|-----------|
| `system` / `developer` messages anywhere | joined into top-level `system` |
| assistant `tool_calls` | `tool_use` blocks (`input` = parsed `arguments`; unparsable → `{}` + `dropped`) |
| consecutive `role: 'tool'` messages | one user message of `tool_result` blocks |
| consecutive same-role messages | merged |
| `image_url` (data URL / http) | `image` `base64` / `url` source |
| `tools` / `tool_choice` / `parallel_tool_calls` | inverse of the slice 1 table |
| `max_tokens` / `max_completion_tokens` | `max_tokens` (default 8192 when absent — Anthropic requires it) |
| `stop` | `stop_sequences` |
| `response_format: json_schema` | forced single tool `json_output` with that schema; the encoder unwraps its `input` as text |
| `n > 1`, `logprobs`, `seed`, `presence_penalty`, `frequency_penalty` | dropped, listed |
| `reasoning_effort` | ignored (Decision 4), audited |

Decoder: Anthropic SSE (`message_start` … `message_stop`, `ping` ignored) and JSON →
events. Encoder: events → OpenAI chat SSE (`chat.completion.chunk`, a usage chunk when
`stream_options.include_usage`, `[DONE]`) or JSON (`chat.completion`). Error bodies →
`{error: {message, type, code}}`.

### Slice 4 — Model map, setup, matrix (CLI + API + dashboard)

- `ClientSchema.model_map` (optional), `ocproxy policy client NAME --model-map
  'claude-*haiku*=MODEL,claude-*=MODEL'` (same shape as `--tools-mode`), Policies page
  editor, `POST /api/translation/model-map`.
- **Claude Code setup at token creation.** Tokens are stored hashed, so the plaintext only
  exists when `token add` or `token rotate` prints it. `token add NAME --for claude-code`
  (and `rotate --for`) prints the env block with the real token: `ANTHROPIC_BASE_URL`,
  `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`. The
  dashboard's create/rotate token dialog shows the same block. (Replaces
  `completions claude-code`: `completions` is shell completion and never sees a token.)
- **Translation matrix.** Clients have no protocol; the request path picks it. So the
  report is per upstream: its wire, its native wires (slice 5), and for each client
  protocol `native` / `translate` / `mismatch`, then per token the upstreams it may use.
  `translationMatrix(ctx)` in `translation-control.ts` feeds `ocproxy doctor`, an
  `ocproxy upstream list` wire column, `GET /api/translation/matrix`, and a Wire column
  on the Upstreams page.

### Slice 5 — Native wires on an upstream (may slip)

- `UpstreamSchema.wire_urls: { openai?: string; anthropic?: string }` — extra native
  endpoints (e.g. DeepSeek, Kimi, GLM, and OpenRouter publish Anthropic-compatible ones).
  `planTranslation` prefers a native wire matching the client protocol, with auth per
  wire (Bearer vs `x-api-key`).
- `ocproxy upstream add|set … --wire-url anthropic=URL`; known-provider hints when the
  base URL host matches. `ocproxy upstream test NAME --wire anthropic` sends one 1-token
  request and reports the verdict. Non-interactive: flags only. Interactive and
  ambiguous: prompt. Dashboard: wire URL fields and a Test button on the upstream editor.
- **No new secret field.** A native wire reuses the upstream's `api_key` with that wire's
  auth header. If a per-wire key is ever needed it goes through `splitSecrets` into
  `secrets.json`, so `config export` and the `config` backup bundle stay key-free.

## Not doing

- Gemini and Responses API translation (follow-up phases on the same event model).
- Signed-thinking round-trip for OpenAI clients on Anthropic (follow-up: signature stash).
- Emulating server-side tools (web search, code execution) on non-Anthropic wires.
- Cross-wire failover. Candidates stay same-type.
- Tool renaming or roster laundering to get Claude Code past the free gate (see
  [`free-lane-gate.md`](./free-lane-gate.md) "Not doing").
- Prompt-cache emulation.

## Affected

- `packages/proxy/src/translate/*` (new).
- `packages/proxy/src/upstreams/types.ts`, every adapter file — `wire`.
- `packages/proxy/src/handler.ts` — `routeProtocol`, `routeUpstreamPath`, header copy in
  `attemptUpstream` and the mesh hop, translation call sites, `count_tokens`, error
  wrapping, free-lane aggregate branch.
- `packages/proxy/src/inspector.ts` — `translated`, `dropped` on `TraceRecord`.
- `packages/proxy/src/forward-headers.ts` (new, slice 0).
- `packages/core/src/config.ts` — `ClientSchema.model_map`,
  `UpstreamSchema.wire_urls` (optional fields; no schema-version bump). Any new
  `@ocproxy/core` export is classified in `expgov.config.ts`.
- `apps/cli` — `translation-control.ts`, `commands/translation-api.ts` (delegated from
  `handleApi`), `policy client --model-map`, `token add|rotate --for claude-code`,
  `upstream add|set --wire-url`, `upstream test --wire`, `doctor`, `upstream list` wire
  column; help snapshots.
- `apps/web` — inspector badge, Policies model map, token dialog setup block, Upstreams
  wire column, wire URLs and Test; mocks in `api.ts`.
- Docs: `docs/endpoints.md` (Anthropic paths, translation, losses), new
  `docs/guides/claude-code.md` (setup, model map, `tools_mode`, losses) registered in
  `docs/index.md` and the VitePress sidebar, `docs/guides/tokens.md`,
  `docs/configuration.md`, `docs/cli.md`, `docs/dashboard.md`;
  `maintainer/systems/upstreams.md` (adapter contract gains `wire`).

## Risks

- **Model fit.** Claude Code's prompt and tool schemas are tuned for Claude; weaker
  models misuse tools. Translation can't fix that. Docs name the models smoke-tested.
- **Context window.** Claude Code assumes about 200k tokens and compacts on that basis.
  Upstreams need `context_window` set so ocproxy's context budgeting trims first.
- **Free gate vs the Claude Code roster.** The gate scores merged rosters (15+ Cursor
  tool names → 429). Claude Code's roster is similar in size and style, so `merge` may be
  rejected. `template` gives the model OpenCode's tool names, which Claude Code can't
  execute. `client` keeps the OpenCode harness prompt, which names tools that aren't
  there. The slice 0 measurement decides the documented setting.
- **Provider quirks.** Tool calls sent as one chunk, no ids, arguments split mid-UTF-8,
  `reasoning` vs `reasoning_content`, usage missing. The decoder must tolerate all of
  them, and fixtures should cover each.
- **Placeholder thinking signatures.** Translated `thinking` blocks come back in later
  Claude Code turns; `anthropicToOpenai` drops them. If the same session is then routed
  to a real Anthropic upstream, Anthropic rejects the fake signatures. Placeholder
  signatures carry an `ocproxy:` prefix, and the Anthropic pass-through strips thinking
  blocks with that prefix. That is the only body edit on a pass-through, and it only
  happens when such blocks are present.
- **Mixed-version mesh.** An old node gets a translated-needing request and returns an
  upstream error. Release notes say: upgrade nodes together.

## Testing

- **Unit (colocated `*.test.ts`, `bun test`):** each request converter over fixtures;
  decoder/encoder round-trips. The stream cases are: text only; reasoning then text; text
  then two parallel tool calls; one tool call whose arguments arrive in one chunk;
  missing tool ids; `length` truncation; usage only in the last chunk; usage absent;
  mid-stream error; JSON (non-stream) for each. Fixtures come from inspector traces of
  real Claude Code / OpenCode sessions, sanitized, under `translate/fixtures/`.
- **Integration (`integration.test.ts`, `fakeUpstream`):**
  - Anthropic client → `openai-compatible` fake SSE: assert the exact Anthropic event
    sequence.
  - The same with `stream: false`.
  - 429 → `rate_limit_error`.
  - Local `count_tokens`.
  - `x-api-key` never reaches the fake.
  - An `opencode-free`-typed fake (base_url override): harness and roster applied after
    translation, with the Anthropic response aggregated.
  - OpenAI client → Anthropic fake (slice 3).
  - `model_map` resolution.
  - Header hygiene on all four copy sites (slice 0), keyless Anthropic upstream included.
- **CI gates:** `StreamEvent` / wire switches use a `never` default so a new event type
  fails to compile. Fixtures load with `path.join(import.meta.dir, …)` and assume no POSIX
  modes (Windows runs the suite). If knip flags `translate/` exports that only tests use,
  slice 1 lands together with slice 2. Full local sequence before every push: lint, knip,
  `madge:circular`, expgov, typecheck, test, build, `scripts/smoke-artifact.ts`.
- **Live smoke (manual, spaced):** rebuild, then drive the globally installed `ocproxy`
  (it links to `apps/cli`, so it runs the current tree) against an isolated
  `OCPROXY_HOME` on a spare port. Never the user's running service.
  - Claude Code with `ANTHROPIC_BASE_URL` → `opencode-free` (`big-pickle`) and
    `opencode-go`: a multi-turn session with file read, edit, and bash, plus one
    interrupted stream.
  - OpenCode → an Anthropic upstream, if a key is available.
  - `pnpm typecheck && pnpm test && pnpm lint` green.

## Done when

- Claude Code completes a multi-turn tool-using session on `opencode-free` and on
  `opencode-go` through ocproxy, and on at least one other OpenAI-compatible upstream.
- An OpenAI client completes a tool-using session on an Anthropic upstream.
- Same-protocol traffic is still a byte pass-through (an integration test asserts
  identical bodies).
- No client credential header reaches any upstream or node.
- Every dropped feature appears in the trace and audit; docs list the losses.
- Every CLI addition has its API route and dashboard control.
- Receipts in `shipped/` (slice 0 alone, then the rest), rows in `shipped/README.md`,
  adapter contract updated in `systems/upstreams.md`, user guide published.

## Revision log

**2026-12-28, after backup and tunnel-hostname shipped.** Changes and why:

1. **Slice 0 covers four header sites, not two, plus keyless Anthropic.** Verified in
   `handler.ts`: two upstream copies and two mesh hops. A keyless `anthropic` upstream
   forwards the client token on the native wire too. One `forwardHeaders` helper so the
   sites cannot drift.
2. **Slice 0 ships alone with its own receipt.** It is a security fix; waiting for the
   translator leaves the leak open.
3. **Added "Shared shape".** Backup proved the split: a control module both surfaces
   call (`controlOrFail` now takes sync or async work), API routes in their own module
   delegated from `handleApi`, a mock per UI addition. The original plan put CLI and
   dashboard work in slice 4 with no layering.
4. **`completions claude-code` → `token add|rotate --for claude-code`.** Tokens are
   hashed; only add and rotate ever hold the plaintext the env block needs.
5. **Doctor "per client protocol" → per-upstream translation matrix.** Clients have no
   protocol field; the request path decides. One function feeds doctor, `upstream list`,
   the API, and the Upstreams page.
6. **Dashboard parity spelled out per CLI addition** (model map, token setup block, wire
   column, wire URLs, wire test), with new UI text in CLI terms ahead of the dashboard
   configuration phase's renaming.
7. **Docs paths fixed.** `apps/docs/content/*` is generated and gitignored; edits go to
   `docs/`, with a new Claude Code guide registered in the index and sidebar.
8. **No new secret field for native wires**, so `config export` and the backup `config`
   bundle stay key-free.
9. **CI and smoke gates written down:** exhaustive `never` switches, Windows-safe
   fixtures, knip/madge on `translate/`, expgov for core exports, the full local
   sequence, and manual smoke through the rebuilt global CLI on an isolated home.
