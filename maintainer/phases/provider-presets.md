# Phase — Provider presets (proposed)

**Status: DONE 2026-12-31** (receipt: ../shipped/provider-presets.md). Source: provider-preset design discussion
and the OpenCode "Add provider" dialog, where the user browses curated providers with
baked-in base URLs and auth shapes instead of hand-filling wire protocol fields. This
doc tracks the design only; no implementation has begun.

## Verified working (do not regress)

- Three wire formats in `packages/proxy/src/translate/`: `openai`, `anthropic`, `gemini`.
  Any client format decodes to neutral `StreamEvent` and encodes to any upstream format.
- Declared-and-probed provider formats (`untested|passed|failed`), `provider probe`
  (including `--all`), `doctor check --refresh-formats`, and inherited effective formats
  for tokens — all landed in `12b019e` and must keep working.
- Existing upstream types (`openai`, `openai-compatible`, `anthropic`, `google`,
  `opencode-free`, `opencode-go`, `opencode-console`) and their adapters stay until the
  migration slice explicitly retires duplicates.
- Custom upstreams (any format directly, no preset) remain a first-class path.

## Goal

Separate **provider presets** from **wire formats**. A wire format is a protocol codec;
a preset is a curated starting configuration (format + defaults) that makes adding a
known provider a browse-and-verify flow rather than a form full of endpoints and headers.
Presets are a layer above the codecs, never a fourth wire protocol.

## Structure

- **Wire formats (three, unchanged as protocols):** `openai`, `anthropic`, `gemini`.
  Drop `openai-compatible` as a **format** — it is just `openai` with no default base URL.
  The distinction moves into presets: a preset can bake in a base URL, while the raw
  `openai` format with an empty base URL keeps the current "bring your own endpoint"
  behavior.
- **Presets (curated, roughly five to ten, room to grow):** OpenAI, Anthropic, Gemini,
  Finis, DeepSeek, OpenCode Console, OpenCode Go, plus future additions (e.g. OpenRouter,
  Kimi, GLM). Each preset = one or more wire formats + baked-in base URL + auth shape
  (Bearer, `x-api-key`, `x-goog-api-key`, custom headers). Preset data lives in its own
  registry, not in the codec layer.
- **Multi-format presets:** OpenCode Go supports multiple formats (`openai`, `anthropic`,
  possibly `gemini`). The preset carries the supported format set; the UI shows the format
  choices before creation so the user picks which wire speaks to that provider.
- **Connection verification is mandatory:** every preset runs a live connection check at
  creation time — including known-good ones. A preset is a convenience, never a trust
  signal; creation fails (or marks the format `failed`) if the probe does not succeed.
- **Custom providers:** choose a wire format directly, no preset, same verification path.

## Three tiers: generic wire, curated preset, dedicated handler

The line between a preset and a handler is **whether the provider needs request-aware
behavior or mutable state**. If the answer is no, it is data, not code.

| Tier | What it is | Examples | Code per provider |
|------|------------|----------|-------------------|
| 1. Generic wire | One of the three codecs (`openai`, `anthropic`, `gemini`) + generic adapter + config fields (`base_url`, `api_key`, `headers`, `formats`) | Venice, DeepSeek, OpenRouter, any OpenAI-compatible endpoint | None |
| 2. Curated preset | Same generic runtime plus baked-in data: default base URL, supported formats, auth shape, static required headers | OpenCode Go, OpenCode Console | None — registry entry |
| 3. Dedicated handler | Request-aware runtime logic: derived headers, body shaping, gate/retry handling, filtered catalog | `opencode-free` (and any provider needing derived per-conversation identity) | Own module + tests |

Boundary test: **does it read the request body, derive a value from it, or hold state
across requests?** Yes → Tier 3 handler. No → Tier 2 preset data. A provider-specific
header name with a static value is still preset data.

Current state against that boundary:

- `packages/proxy/src/upstreams/go.ts` and `console.ts` are Tier 2 data written as
  adapters. Go sets `authorization` and only sets `x-opencode-session` when both
  `requires_session` and a static `session` are configured (`go.ts:16`); Console sets
  only `authorization`. Neither has Go- or Console-specific wire logic. `buildUrl` in
  both is a raw `root + incomingPath` join, which the generic adapter already covers.
  Both retire into the preset registry when it lands; `upstream.add`/`set` and
  `handler.ts` must keep working with their existing `type` values.
- `packages/proxy/src/upstreams/free.ts` plus `free-lane/*` genuinely earn a handler:
  CLI impersonation headers, session minting, trace IDs, harness/tool body shaping,
  gate handling, and free-model catalog filtering. It stays Tier 3.
- Custom `headers` on any upstream are static strings applied after `applyAuth`
  (`handler.ts:939`). They are Tier 1/Tier 2 config, not a session-identity mechanism.

### OpenCode Go session header — where presets stop

OpenCode Go requires a stable `x-opencode-session` per conversation for routing and
prompt caching, and rejects requests without one (`MissingSessionID`). OpenCode's
gateway docs specify one stable ID per conversation — not a new ID every request and
not one shared ID across unrelated conversations. Console Models also use the header
for prompt caching, where it is optional.

Static `--session` / `--header "x-opencode-session: ses_..."` stops the 400, but sends
the same ID for every chat through that upstream. That is not free and not cached:
concurrent conversations with different histories evict each other's cached prefixes,
so the proxy loses the cache affinity Go was configured for. Cursor's BYOK override
can't send custom headers and its requests originate from Cursor's servers, so a local
`127.0.0.1` proxy is also unreachable — a public HTTPS tunnel is required for Cursor.

Deriving a fresh ID per conversation requires the request body and a bounded TTL map,
so it is **out of scope for this phase** and tracked separately in
[`session-affinity.md`](./session-affinity.md). Presets carry only the static
`x-opencode-session` field; the session resolver is an opt-in Tier 3 addition on the
data plane.

## Ordered work

1. **Preset registry and schema.** Define the preset shape (id, display name, supported
   formats, base URL, auth shape, headers, notes) and the curated list above. Keep it
   separate from `packages/proxy/src/translate/registry.ts`.
2. **Retire `openai-compatible` as a format type.** Collapse format values to
   `openai|anthropic|gemini`, migrate existing `openai-compatible` upstreams to `openai`
   with their existing base URL preserved, update CLI help/snapshots, format probe,
   and `--formats` parsing. Verify no wire behavior changes.
3. **Preset-aware provider creation.** CLI `provider add --preset <id> [--format <fmt>]`
   pre-fills base URL and auth from the preset, still performs the live connection check,
   and persists the chosen format with its probe verdict. `provider add` without a preset
   keeps the direct-format path.
4. **Dashboard preset gallery.** "Add provider" opens a preset gallery first; selecting a
   preset shows its format choices when it supports more than one, then the credential
   fields, then a verified creation step that runs the live probe before saving. A
   "Custom provider" entry skips the gallery and picks a wire format directly.
   Preset icons live in `apps/web/src/assets/providers/`, next to the host marks in
   `apps/web/src/assets/os/`. A preset without an icon keeps the provider letter or
   the generic provider mark.
5. **Tests and docs.** Coverage for preset defaults, multi-format choice, probe-on-create
   (success and failure), migration of `openai-compatible` upstreams, and CLI/API parity;
   update `docs/cli.md`, `docs/guides`, and `maintainer/systems/upstreams.md`.

## Out of scope

- Adding new wire protocols or changing `StreamEvent` translation semantics.
- Blindly trusting preset defaults or skipping the probe for curated providers.
- Provider-specific model catalogs, pricing, or OAuth flows beyond static auth shapes.
- Derived per-conversation session IDs or other request-aware header logic
  ([`session-affinity.md`](./session-affinity.md)).
- Starting any of the above before this phase is approved — this doc is a proposal only.
