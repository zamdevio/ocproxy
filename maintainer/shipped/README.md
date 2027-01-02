# Shipped

Receipts for completed work — **one file per area**, merged from the older
per-slice docs. Keep this index as the map; do not add numbered slice files.
Durable cross-area maps live under [`../systems/`](../systems/); phase designs
for open work live under [`../phases/`](../phases/README.md).

## Product surface and runtime

| Receipt | Notes |
|---------|--------|
| [publish](./publish.md) | Docs site + npm package publish |
| [product-surface](./product-surface.md) | Current CLI, dashboard, and core |
| [runtime-cli](./runtime-cli.md) | Runtime ports + CLI skeleton |
| [test-harness](./test-harness.md) | Integration tests + help snapshots |
| [hardening](./hardening.md) | Errors, SSRF, timeouts, log retention |
| [install-scripts](./install-scripts.md) | README + docs install rewritten: download-then-read-run, no pipe-to-shell |

## Config and storage

| Receipt | Notes |
|---------|--------|
| [config](./config.md) | Paths, config store, schema migrations, hot reload, schema-version guard |
| [secrets-tokens](./secrets-tokens.md) | Secrets split + token scopes/rotation |
| [storage](./storage.md) | Disk hygiene, capture defaults, retention, SQLite state DB, backup + JSONL cleanup |
| [backup](./backup.md) | `backup export\|import`, sealed archives, safety copy + rollback, Backup page |
| [trace-cap](./trace-cap.md) | Inspector trace cap setting (storage.inspector.trace_cap, default 200; `null` disables count cap). Wired through trimInspectorRows, readTraces default limit, /api/inspector. |
| [session-affinity](./session-affinity.md) | Per-conversation x-opencode-session derivation for opencode-go/console (3-tier resolution: client hint → static override → content fingerprint; bounded LRU TTL map). |

## Data plane and providers

| Receipt | Notes |
|---------|--------|
| [auth](./auth.md) | Client + dashboard auth |
| [data-plane](./data-plane.md) | Proxy handler, guards, audit |
| [usage-read](./usage-read.md) | `GET /v1/usage` for tokens with the `usage` scope |
| [unified-server](./unified-server.md) | Single-port server + feedback |
| [protocol-translation](./protocol-translation.md) | Anthropic ⇄ OpenAI ⇄ Gemini translation, wire codecs, probes, hardening |
| [upstreams-builtins](./upstreams-builtins.md) | Built-in registry + accessor |
| [upstreams-usage-egress](./upstreams-usage-egress.md) | Adapters, usage, egress, config import/edit |
| [free-lane](./free-lane.md) | Free-lane impersonator + gate rejections |
| [nodes](./nodes.md) | Gateway history, node pool, provider mesh, node session tokens |
| [context-upgrade-metrics](./context-upgrade-metrics.md) | Context, upgrade, peer throttle, metrics |
| [service-model](./service-model.md) | Cross-platform service; systemd removed |

## Console (dashboard)

| Receipt | Notes |
|---------|--------|
| [console](./console.md) | Everything: config management, naming, control layers, console look, controls, polish; includes the early dashboard v1 + pairing receipts |
| [console-compact](./console-compact.md) | Icon buttons for Refresh and table/row actions |
| [console-tables](./console-tables.md) | Shared DataTable + Pager, server-paged Tokens, all list tables converted |
| [console-layout](./console-layout.md) | Small-screen shell padding, toast placement/cap, Settings card reflow |
| [console-sweep](./console-sweep.md) | Route/page contract sweep: 20 dispatch-level tests through the unified handler |

The separate `dashboard*.md`, `console-*.md`, and `dashboard-config-*.md`
files were folded into `console.md` (2026-12-31); `pairing.md` covers only the
pairing links/QR surface.

## Exposure

| Receipt | Notes |
|---------|--------|
| [exposure](./exposure.md) | Tunnel lifecycle, hostname/zone/route, tailscale, remote session hygiene |
| [pairing](./pairing.md) | Pairing flow, single-use links, QR |

## Other

| Receipt | Notes |
|---------|--------|
| [port-conflict](./port-conflict.md) | Fail-fast port bind names another ocproxy on Windows or WSL |

## v0.6.0 tracks

| Receipt | Notes |
|---------|--------|
| [bind-coherence](./bind-coherence.md) | Config `host` is the single bind authority; upgrade hardening (orphan reap, retry, rollback); confirm-to-widen; one-click rebind |
| [non-chat-passthrough](./non-chat-passthrough.md) | Chat-only translation gate; raw byte pass-through for media/embeddings routes; `?model=` selection; audited translation drops |
| [request-normalization](./request-normalization.md) | Wire-aware chat payload normalization, tool-turn translation fixes, target-wire `formats[].base_url`, mesh failover headers (BUG-041), session affinity gate |
| [ui-tweaks](./ui-tweaks.md) | T1–T5: `?section=` deep links, consolidated Inspector capture block, Usage settings block, Config section redirects, exposure-aware Pairing mint surface chooser |
| [access-tiers](./access-tiers.md) | Per-surface capability matrix (`ui.access.<surface>.<capability>`), server 403 boundary, disabled-with-reason UI, Settings matrix, tailnet/cloudflared opt-in |
| [onboarding](./onboarding.md) | First-pair setup wizard (`ui.onboarded`, presets, custom exposure/access/retention, rerun entry) |
| [polish](./polish.md) | README/docs-site refresh, generated llms files, release-hosted installers with version/dry-run, demo seed + video/poster, package metadata and community files, final bug-scan fixes |
| [tailnet-bind](./tailnet-bind.md) | Direct tailnet access binds the current tailnet IP only (never 0.0.0.0) with a loopback companion listener and stale-IP refresh |
| [deep-audit](./deep-audit.md) | Second repo-wide audit: proxy/core, CLI/service/exposure, and dashboard fixes |
| [checklist](./checklist.md) | v0.6.0 checklist completion: legacy alias/protocol cleanup, session_mode, probe/format UX, CSRF cache, translation fields, tests |
| [tweaks](./tweaks.md) | Pending tweaks 1–7 (section links, orphan sweep totals, Rules/RowMenu, Models cards, node-token provider/model allowlists + edit) and the completed manual-checkout note |

## Bugs fixed (closed defects)

| Bug | Fix |
|-----|-----|
| BUG-001 | Provider and mesh hops drop the dashboard session cookie and other browser-only headers. Playground data-plane fetches use `credentials: 'omit'`. |
| BUG-002 | Outbound provider and mesh URLs drop the client `?key=` credential. |
| BUG-003 | Loopback mint and session routes need the local control secret or a signed-in local dashboard session. CORS applies only to the data plane, `/health`, and `/api/node-info`. |
| BUG-004 | `/api/config/key` is local-only; GET redacts secrets unless `reveal=1`. |
| BUG-005 | Data-plane responses drop `set-cookie` and send sandbox CSP plus nosniff. Inspector media outside a raster/audio/video allowlist is served as an attachment. |
| BUG-006 | Local control requires a loopback peer, a local Host, and no forwarding headers. Mint uses that same check. |
| BUG-007 | Gemini URL models are authoritative for allow/deny policy, including after alias stripping and when the body is not JSON. |
| BUG-008 | Model catalogs fetch from the provider's own `catalog_url` or `base_url/models`. A leftover global `catalog_url` is ignored and cannot send every provider's credentials to one host. |
| BUG-009 | `?token=` sign-in shares the POST `/login` throttle. Tunnel and tailnet hops key both that throttle and the data-plane auth throttle on the forwarded client address. |
| BUG-010 | Custom dashboard tokens need 16 characters and never store or echo a prefix. Replacing or clearing the token can end existing dashboard sessions (`--revoke-sessions` / `revoke_sessions`). |
| BUG-011 | `POST /api/import` returns only `ok`, `dry_run`, `merged`, `changed`, and `kept`. The restored config, including secrets, stays out of the response. |
| BUG-012 | `redactConfig` masks `previous_token_hash` the same way as `token_hash`, including on `GET /api/config`. |
| BUG-013 | Anonymous `GET /api/node-info` returns only `host_id`. Hostname and user require a node-session token. |
| BUG-014 | Dashboard POSTs keep their bodies: settings reads only owned routes; malformed JSON is 400. Tests go through `createUnifiedHandler`. |
| BUG-015 | Dashboard stop/restart reply with JSON first; restart uses `scheduleServiceRestart`; start is CLI-only. |
| BUG-016 | Remote Overview and Playground read tokens and status instead of local-only `/api/config`. |
| BUG-017 | Inspector clear is local-only and removes media directories through the fs port. |
| BUG-018 | Unknown API routes return 404; known config routes method-check. |
| BUG-019 | Dashboard binary assets are served as bytes; `robots.txt` is text. |
| BUG-020 | Config key writes refuse redacted secrets; array unset and dotted names work; a failed validate no longer hides the page. |
| BUG-021 | Config import keeps `failover`. |
| BUG-022 | Settings, Failover, and Context skip form resets while the form is dirty. |
| BUG-023 | Session and Settings confirm handlers toast errors. |
| BUG-024 | Unused Policies weight field removed from the UI, API, and help. |
| BUG-025 | `/api/models` reads cache files for configured providers only. |
| BUG-026 | A provider with no declared formats passes its adapter native wire. Declared formats still need a passed probe. |
| BUG-027 | Format probes use the same adapter auth, headers, and egress as live traffic, pick a real model, accept a finish without text, and refresh stale or undeclared formats. |
| BUG-028 | Editing formats keeps a stored probe verdict for formats that stay declared. `passed` still requires a real probe. |
| BUG-029 | Cross-format requests use the path the handler built and the target format's auth. Convert routes drop the client query string, native `count_tokens` keeps its path, and OpenAI streams do not get `?stream=1`. |
| BUG-030 | Gemini URL models keep provider prefixes until routing strips them. Native paths forward the resolved model, conversion decoding uses that model, and converted Gemini bodies omit the stray `model` field. |
| BUG-031 | Gemini stream encoding emits `candidates` on every chunk, so a three-part stream keeps the middle delta. |
| BUG-032 | Converted SSE is translated as chunks arrive. Converted provider errors are recorded in the inspector. |
| BUG-033 | Free-lane requests translate to OpenAI first, then shape. Non-streaming Anthropic and Gemini clients get an aggregated completion in their own format. |
| BUG-034 | Model routing accepts both the provider name and its `id` as the `prefix:model` form, and strips either prefix before forwarding. |
| BUG-035 | Proxy catalogs read OpenAI `data` and Gemini `models`, strip `models/` prefixes, and refresh a legacy id-array cache that has no timestamp. |
| BUG-036 | The data plane reads `failover` from the loaded config. Disabled failover stays on the first provider, and a hop is skipped when it cannot speak the chosen target format. |
| BUG-037 | Token allow and deny lists match model globs, including on `/v1/models`. |
| BUG-038 | A `max_output_tokens` rule writes Anthropic `max_tokens` and Gemini `generationConfig.maxOutputTokens`. Context trimming also reads Gemini `contents`. |
| BUG-039 | When several formats passed, a client format that did not pass converts to the adapter native wire, else the first passed format in openai, anthropic, gemini order. |
| BUG-040 | Data-plane CORS allows `x-goog-api-key`, `anthropic-version`, and `anthropic-beta`, and exposes `x-ocproxy-reason`. The unified server and the proxy share one helper. |
| BUG-041 | Mesh failover and first-hop hops forward `route.protocol` headers and normalized client bodies instead of hardcoding `openai` and raw bytes. |
| BUG-044 | Inspector now records Gemini prompts, request media, and stream state; reply parser reads Gemini candidate parts. |
| BUG-057 | Truncated 200 streams get a synthetic terminal/error frame, audit warning, and `truncated` trace flag; empty 200 streams fail over before bytes are committed. |
| BUG-054 | Overview and Usage label the averaged first-response duration "Avg TTFB" with an explanation that it is time to first provider response. |
| BUG-042 | Token views report the formats inherited from the token's providers. The CLI list/get output and the Tokens page show them. |
| BUG-043 | Inspector replay uses the captured route and format, strips the client path prefix, converts a translated body to the provider format, and walks configured egress. |
| BUG-045 | `service start` and dashboard restart pass `--config` through to the background process. |
| BUG-046 | Pairing uses `--port`, then the running service port, then config. A Tailscale bind widen keeps that port and warns that existing links stop working. |
| BUG-047 | The CLI parser uses declared options: boolean flags keep the next word, `-q` means quiet, and `--flag=value` works. |
| BUG-048 | `--default-model` is a declared provider flag. `provider probe NAME` defaults to openai; bare `probe` asks for a name or `--all`. |
| BUG-049 | Runtime config overlays use `OCPROXY_PORT` and the other `OCPROXY_*` names. Generic `PORT` is ignored, and env overlays are not written back to `config.json`. |
| BUG-050 | Schema 6 drops unused `nodes`, `expose`, `ui.port`, and `proxy_token` so defaults cannot restore them. |
| BUG-051 | Probe-refresh tests already use `os.tmpdir()` via `mkdtemp`; the hardcoded `/tmp` path is gone. |
| BUG-052 | `provider test` sends the provider's custom headers and walks configured egress, matching model listing. |
| BUG-053 | Overview Traffic over time bars get a used track height, so daily request columns paint. |
| BUG-055 | Inspector Total on streams is measured when the response body ends, so it can exceed TTFB. |
| BUG-056 | Replay of an oversized capture works: JSON request bodies up to 256 KB are stored whole (`REPLAY_BODY_LIMIT`); bigger ones keep the preview and replay reports "too large to store whole". Verified 2026-12-31 on a real 216 KB free-lane trace replayed with a 200 response. |
| BUG-059 | Remote dashboard mutations without a capability map (`/api/failover`, `DELETE /api/logs`, session limit/revoke, backup export/import) now require their capability; config-import restores also require `manage-settings`. |
| BUG-060 | `view: false` on a remote surface now blocks every authenticated `/api/*` read, including `/api/events` and inspector media, not only storage/inspector. |
| BUG-061 | Remote backup import that touches the `config` bundle requires `manage-settings`, so a read-only tunnel session cannot replace config and access rules. |
| BUG-062 | Provider concurrency slots are released on network failures, empty streams, and tool-shape retries, so one failed attempt no longer blocks the provider at `concurrency: 1`. |
| BUG-063 | Egress network/timeout flags reset per attempt; a successful direct egress after a dead egress no longer triggers a false failover. |
| BUG-064 | A reader rejection before the first SSE chunk is caught and fails over instead of escaping as a 500 and leaking a concurrency slot. |
| BUG-065 | Pairing text/QR links follow the selected remote surface and exposure gates; explicit `pair --port` restarts a running service on the requested port. |
| BUG-066 | Model policy checks only strip a `<provider>:` prefix when it matches a configured provider name/id; colon-bearing IDs like `llama3:8b` stay intact. |
| BUG-067 | Failover slices usable candidates before applying `max_retries`, URL guards cover failover candidates, and the free-lane template retry uses the guarded egress/concurrency/peek path. |
| BUG-068 | Truncated SSE wrapping stops retaining terminal stream buffers and separates a synthetic error frame from an unterminated partial event. |
| BUG-069 | Onboarding saves through `/api/settings` with explicit preset flags, works from a paired remote surface while `ui.onboarded` is false, and removes the duplicate skip write. |
| BUG-070 | `pair start/rotate` only resets onboarding when setup was never completed; a completed `ui.onboarded: true` is preserved, and `--no-onboarding` is a declared flag. |
| BUG-071 | Recent-day padding and usage day buckets step calendar dates instead of fixed 24h spans, so DST transitions neither skip nor duplicate days. |
| BUG-072 | A malformed cookie value (`theme=%`) no longer throws `URIError` in the dashboard handler. |
| BUG-073 | State DB migration serializes the `truncated` column add and version bump in `BEGIN IMMEDIATE`, avoiding duplicate-column races between processes. |
| BUG-074 | `@ocproxy/core` opens SQLite through Bun in Bun and `node:sqlite` under Node, so importing the core root no longer fails on `bun:sqlite` in the Node runtime. |

The BUG-041/044/054 entries in `maintainer/phases/bugs.md` were verified as
duplicates/no-ops when their ranges closed; the latest closed id is BUG-074.
