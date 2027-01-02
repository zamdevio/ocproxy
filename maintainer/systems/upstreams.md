# Providers

Adapter contract: `fetchModels`, `buildUrl`, `applyAuth`, `request`.

Types: `opencode-free`, `opencode-go`, `opencode-console`, `openai`, `anthropic`,
`google`. Schema 7 renamed `openai-compatible` to `openai` (base URL semantics
unchanged: no adapter default means the config must supply one); the legacy
spelling still resolves through the adapter registry.

Provider presets: `packages/core/src/provider-presets.ts` is a pure-data
registry (formats, baked-in base URL, auth shape, docs link). Creation flows:
CLI `provider presets` / `provider add NAME --preset ID`, dashboard gallery on
the Providers page (rides `GET /api/providers`). The mandatory live probe still
gates the format verdict — presets are convenience, never trust.

Per-format endpoints: `formats[].base_url` overrides the provider-wide
`base_url` for that wire only (some providers serve OpenAI and Anthropic
compatibility on different hosts). Adapters, the format probe, and model
catalog reads all resolve through `wireBaseUrl`/`baseUrl` in
`packages/proxy/src/upstreams/shared.ts`; changing a per-format endpoint resets
that format's probe verdict only. The dashboard FormatEditor exposes one
endpoint field per declared format.

Custom provider icons: `PUT/GET/DELETE /api/providers/:name/icon`
(`apps/cli/src/api/provider-icons.ts`) stores one image ≤256 KiB (PNG/JPEG/
WebP/SVG, magic-byte sniffed) under `data/provider-icons/` and serves it with
scripts stripped for SVG. Uploaded icons render wherever `ProviderIcon` does;
presets keep their baked-in brand marks from `apps/web/src/assets/providers/`,
and every other provider falls back to a deterministic two-letter monogram.

Dashboard last-used tracking: every proxied token touch writes a throttled
(≥60s) timestamp to `state/node-link-seen.json` (filename predates the
generalization), surfaced as `last_used` on token views and the API tokens
table. Token `status` was dropped from views/API/UI — expiry is visible via
`expires_at` and the grace note in the edit dialog.

Routing: `<provider>:<model>` forces a provider; provider-alias prefixes stripped;
otherwise first provider whose catalog contains the model; no match → 400 with list.
A client format that passed routes native. Otherwise the request converts to the
adapter native wire when that format passed, else the first passed format in
openai, anthropic, gemini order. Converted SSE is translated as chunks arrive.
Converted provider errors are recorded in the inspector.
Model catalogs cached 6h in `data/cache/models/`.
The cache shape is `{ v: 2, at, ids }`. A plain id array is stale and is refreshed; it is kept only if the refresh fails.
`models --refresh` and `/api/models?refresh=1` fetch again. A failed refresh
keeps the previous catalog.

Custom provider headers are sent on provider requests and model fetches.
Secret-looking header values are redacted. They are static per-provider strings,
not a per-conversation session identity mechanism.

Three tiers govern where provider behavior lives (design in
[`../shipped/provider-presets.md`](../shipped/provider-presets.md)): generic wire +
config fields (e.g. Venice), curated preset data (e.g. OpenCode Go/Console), and
dedicated request-aware handlers (`opencode-free`, and future derived session
affinity). A provider earns a handler only when it needs the request body, a derived
value, or mutable state; static defaults and static headers stay data.
``go.ts` and `console.ts` are Tier 2 data expressed as adapters (their type
values are also preset `upstream_type`s).

`opencode-go` requires a stable per-conversation `x-opencode-session` for routing
and prompt caching; `opencode-console` uses it for prompt caching. A static
`--session` or `--header` sends one ID for every chat and loses cache affinity;
derived per-conversation IDs are scoped in
[`../shipped/session-affinity.md`](../shipped/session-affinity.md).

`opencode-free` lists only free models. When the catalog has no cost info,
the filter keeps `big-pickle` and ids ending in `-free`.

A client token lists models only for the providers it can use.
