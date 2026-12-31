# Shipped

Receipts for completed work. Add one file when a slice lands; keep this index
as the map.

## Publish and product surface

| Receipt | Notes |
|---------|--------|
| [publish](./publish.md) | Docs site + npm package publish |
| [product-surface](./product-surface.md) | Current CLI, dashboard, and core |
| [runtime-cli](./runtime-cli.md) | Runtime ports + CLI skeleton |
| [paths-config-services](./paths-config-services.md) | Paths, config store, services, policy, CI |
| [exposure-packaging](./exposure-packaging.md) | Tailscale / cloudflared / npm packaging |

## Auth, data plane, upstreams

| Receipt | Notes |
|---------|--------|
| [auth](./auth.md) | Client + dashboard auth |
| [data-plane](./data-plane.md) | Proxy handler, guards, audit |
| [upstreams-usage-egress](./upstreams-usage-egress.md) | Adapters, usage, egress, config import/edit |
| [upstreams-builtins](./upstreams-builtins.md) | Built-in registry + accessor |
| [secrets-tokens](./secrets-tokens.md) | Secrets split + token scopes/rotation |
| [free-lane](./free-lane.md) | Free-lane impersonator (S1) |

## Dashboard, pairing, service

| Receipt | Notes |
|---------|--------|
| [dashboard](./dashboard.md) | Dashboard v1 + node/client CRUD |
| [pairing](./pairing.md) | Pairing flow |
| [unified-server](./unified-server.md) | Single-port server + feedback |
| [service-model](./service-model.md) | Cross-platform service; systemd removed |
| [context-upgrade-metrics](./context-upgrade-metrics.md) | Context, upgrade, peer throttle, metrics |

## Gateway, lifecycle, hardening

| Receipt | Notes |
|---------|--------|
| [gateway](./gateway.md) | Original gateway router (historical) |
| [nodes-gateway-merge](./nodes-gateway-merge.md) | Phases 1–5: nodes, sessions, SEO, `/gateway` on/off |
| [config-lifecycle](./config-lifecycle.md) | Schema migrations + hot reload |
| [test-harness](./test-harness.md) | Integration tests + help snapshots |
| [hardening](./hardening.md) | Errors, SSRF, timeouts, log retention |
| [exposure-lifecycle](./exposure-lifecycle.md) | Tunnel/tailscale control modules, pair keeps named tunnel, off removes serve, session surfaces |
| [free-lane-gate](./free-lane-gate.md) | Gate 429 labelled, no cooldown, per-client `tools_mode` |
| [tunnel-hostname](./tunnel-hostname.md) | Zone check on `tunnel use`, `route --dry-run` preview, `--force` to overwrite, session revoke on tunnel switch |
| [backup](./backup.md) | `backup export\|import`, sealed archives, safety copy + rollback, Backup page |

## Provider-first mesh

| Receipt | Notes |
|---------|--------|
| [provider-mesh](./provider-mesh.md) | `/v1` mesh, nodes rotate/enroll, Sessions Nodes tab, catalog merge, `/gateway` removed |

## Dashboard configuration management

| Receipt | Notes |
|---------|--------|
| [dashboard-config](./dashboard-config.md) | Original phase design; remaining work moved to [`console`](./console.md) |
| [dashboard-config-0](./dashboard-config-0.md) | Slice 0: import keeps secrets, Context saves, sign out ends the session, `*` rules fire, rotate grace works, expiry parsed, valid upstream types, settings/playground/rules fixes |
| [dashboard-config-1](./dashboard-config-1.md) | Slice 1: "API token" naming across CLI, API (`/api/tokens`, old paths aliased), dashboard (`#/tokens`, `#/tunnel`), and docs |
| [dashboard-config-2](./dashboard-config-2.md) | Slice 2: one token control module behind CLI and API; dashboard edit, history, and audit log; create defaults upstreams the same way everywhere; tests sealed off from the real home |
| [dashboard-config-3](./dashboard-config-3.md) | Slice 3: upstream writes all through the accessor; dashboard edit, test, clear default; CLI `upstream get`, `default --clear`, `none` clears |
| [dashboard-config-4](./dashboard-config-4.md) | Slice 4: shared rules and context control modules; rule edit and reorder; per-token context overrides |
| [dashboard-config-5](./dashboard-config-5.md) | Slice 5: shared nodes and egress control modules |
| [console-ui](./console-ui.md) | Console-style dashboard restyle (`b7544e9`); final pass moved to [`console`](./console.md) |
| [console-1](./console-1.md) | Console slice 1: settings CLI, session revoke-all, pairing token control, tunnel create-and-use, local-only UI, dead keys, `/api/expose` removed |
| [console-2](./console-2.md) | Console slice 2: provider naming (D1) across CLI, API, dashboard, and docs; old names aliased for one release |
| [console-3](./console-3.md) | Console slice 3: shared page headers, login chrome, anti-flash, chips, and the mobile More drawer |
| [console-close](./console-close.md) | Console close-out: browser pass and production restart on the new bundle |
| [storage-0](./storage-0.md) | Storage slice 0: media folders only on write, orphan sweep, disk byte counts |
| [storage-1](./storage-1.md) | Storage slice 1: inspector capture off until enabled; usage and logs stay on |
| [storage-2](./storage-2.md) | Storage slice 2: retention presets and clear |
| [storage-3](./storage-3.md) | Storage slice 3: SQLite state database module, JSONL writers unchanged |
| [storage-4](./storage-4.md) | Storage slice 4: usage reads from SQLite, JSONL writers stay until slice 6 |
| [storage-5](./storage-5.md) | Storage slice 5: audit and inspector reads from SQLite, media stays on disk |
| [storage-6](./storage-6.md) | Storage slice 6: backup includes the state database; JSONL writers removed |
| [schema-guard](./schema-guard.md) | `schema_version` is read-only; a hand-edited future version can be restored |
| [console-controls](./console-controls.md) | Dashboard chrome, Config deep links, site-wide toggles |
| [console-controls-0](./console-controls-0.md) | Header Command Menu and sidebar theme/Cmds removed; Ctrl+K stays |
| [console-controls-1](./console-controls-1.md) | Config token and provider keys are read-only and Edit opens the item |
| [console-controls-2](./console-controls-2.md) | Checkboxes became toggles; Settings switches autosave |
| [port-conflict](./port-conflict.md) | Fail-fast port bind names another ocproxy on Windows or WSL; `/health` body stays `{ ok: true }` |
| [port-conflict-design](./port-conflict-design.md) | Phase design for the port-conflict fail-fast |
| [console](./console.md) | Console phase design; close-out receipt is [`console-close`](./console-close.md) |
| [dashboard-pass](./dashboard-pass.md) | Dashboard pass design: toasts, timezone, overview, chrome, models |
| [dashboard-pass-receipt](./dashboard-pass-receipt.md) | Dashboard pass landed |
| [console-polish-0](./console-polish-0.md) | Config dialogs + git-style import diff, backup preview, settings retention dialog + byte units, inspector Manage, toast hold, replay 256 KB bodies, harness toggle + client default |
| [bug056-verify](./bug056-verify.md) | BUG-056 verified on a real 216 KB trace replay (200) on the primary instance; defect closed |
| BUG-050 | Schema 6 drops unused `nodes`, `expose`, `ui.port`, and `proxy_token` so defaults cannot restore them. |
| BUG-014 | Dashboard POSTs keep their bodies: settings reads only owned routes; malformed JSON is 400. Tests go through `createUnifiedHandler`. |
| BUG-015 | Dashboard stop/restart reply with JSON first; restart uses `scheduleServiceRestart`; start is CLI-only. |
| BUG-004 | `/api/config/key` is local-only; GET redacts secrets unless `reveal=1`. |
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
| BUG-001 | Provider and mesh hops drop the dashboard session cookie and other browser-only headers. Playground data-plane fetches use `credentials: 'omit'`. |
| BUG-002 | Outbound provider and mesh URLs drop the client `?key=` credential. |
| BUG-026 | A provider with no declared formats passes its adapter native wire. Declared formats still need a passed probe. |
| BUG-027 | Format probes use the same adapter auth, headers, and egress as live traffic, pick a real model, accept a finish without text, and refresh stale or undeclared formats. |
| BUG-003 | Loopback mint and session routes need the local control secret or a signed-in local dashboard session. CORS applies only to the data plane, `/health`, and `/api/node-info`. |
| BUG-005 | Data-plane responses drop `set-cookie` and send sandbox CSP plus nosniff. Inspector media outside a raster/audio/video allowlist is served as an attachment. |
| BUG-006 | Local control requires a loopback peer, a local Host, and no forwarding headers. Mint uses that same check. |
| BUG-007 | Gemini URL models are authoritative for allow/deny policy, including after alias stripping and when the body is not JSON. |
| BUG-008 | Model catalogs fetch from the provider's own `catalog_url` or `base_url/models`. A leftover global `catalog_url` is ignored and cannot send every provider's credentials to one host. |
| BUG-028 | Editing formats keeps a stored probe verdict for formats that stay declared. `passed` still requires a real probe. The dashboard refuses to probe while unsaved endpoint fields would make the check hit the old provider. |
| BUG-029 | Cross-format requests use the path the handler built and the target format's auth. Convert routes drop the client query string, native `count_tokens` keeps its path, and OpenAI streams do not get `?stream=1`. |
| BUG-030 | Gemini URL models keep provider prefixes until routing strips them. Native paths forward the resolved model, conversion decoding uses that model, and converted Gemini bodies omit the stray `model` field. |
| BUG-031 | Gemini stream encoding emits `candidates` on every chunk, so a three-part stream keeps the middle delta. |
| BUG-033 | Free-lane requests translate to OpenAI first, then shape. Non-streaming Anthropic and Gemini clients get an aggregated completion in their own format. |
| BUG-034 | Model routing accepts both the provider name and its `id` as the `prefix:model` form, and strips either prefix before forwarding. |
| BUG-035 | Proxy catalogs read OpenAI `data` and Gemini `models`, strip `models/` prefixes, and refresh a legacy id-array cache that has no timestamp. |
| BUG-036 | The data plane reads `failover` from the loaded config. Disabled failover stays on the first provider, and a hop is skipped when it cannot speak the chosen target format. |
| BUG-037 | Token allow and deny lists match model globs, including on `/v1/models`. |
| BUG-038 | A `max_output_tokens` rule writes Anthropic `max_tokens` and Gemini `generationConfig.maxOutputTokens`. Context trimming also reads Gemini `contents`. |
| BUG-039 | When several formats passed, a client format that did not pass converts to the adapter native wire, else the first passed format in openai, anthropic, gemini order. |
| BUG-032 | Converted SSE is translated as chunks arrive. Converted provider errors are recorded in the inspector. |
| BUG-040 | Data-plane CORS allows `x-goog-api-key`, `anthropic-version`, and `anthropic-beta`, and exposes `x-ocproxy-reason`. The unified server and the proxy share one helper. |
| BUG-042 | Token views report the formats inherited from the token's providers. The CLI list/get output and the Tokens page show them. |
| BUG-043 | Inspector replay uses the captured route and format, strips the client path prefix, converts a translated body to the provider format, and walks configured egress. |
| BUG-009 | `?token=` sign-in shares the POST `/login` throttle. Tunnel and tailnet hops key both that throttle and the data-plane auth throttle on the forwarded client address. |
| BUG-010 | Custom dashboard tokens need 16 characters and never store or echo a prefix. Replacing or clearing the token can end existing dashboard sessions (`--revoke-sessions` / `revoke_sessions`). |
| BUG-011 | `POST /api/import` returns only `ok`, `dry_run`, `merged`, `changed`, and `kept`. The restored config, including secrets, stays out of the response. |
| BUG-012 | `redactConfig` masks `previous_token_hash` the same way as `token_hash`, including on `GET /api/config`. |
| BUG-013 | Anonymous `GET /api/node-info` returns only `host_id`. Hostname and user require a node-session token; `nodes probe` sends that token and still stores `host_id` from the public payload. |
| BUG-045 | `service start` and dashboard restart pass `--config` through to the background process. |
| BUG-046 | Pairing uses `--port`, then the running service port, then config. A Tailscale bind widen keeps that port and warns that existing links stop working. |
| BUG-047 | The CLI parser uses declared options: boolean flags keep the next word, `-q` means quiet, and `--flag=value` works. |
| BUG-048 | `--default-model` is a declared provider flag. `provider probe NAME` defaults to openai; bare `probe` asks for a name or `--all`. `--requires-session` refuses requests until a session is set or the client sends one. |
| BUG-049 | Runtime config overlays use `OCPROXY_PORT` and the other `OCPROXY_*` names. Generic `PORT` is ignored, and env overlays are not written back to `config.json`. |
| BUG-052 | `provider test` sends the provider's custom headers and walks configured egress, matching model listing. |
| BUG-053 | Overview Traffic over time bars get a used track height, so daily request columns paint. |
| BUG-055 | Inspector Total on streams is measured when the response body ends, so it can exceed TTFB. |
| BUG-051 | Probe-refresh tests already use `os.tmpdir()` via `mkdtemp`; the hardcoded `/tmp` path is gone. |
| BUG-056 | Replay of an oversized capture works: JSON request bodies up to 256 KB are stored whole (`REPLAY_BODY_LIMIT`); bigger ones keep the preview and replay reports "too large to store whole". Verified 2026-12-31 on a real 216 KB free-lane trace replayed with a 200 response. |

Durable maps live under [`../systems/`](../systems/).

## Protocol translation

| Receipt | Notes |
|---------|--------|
| [protocol-translation-0](./protocol-translation-0.md) | Slice 0: `wire` on adapters, one `forwardHeaders` across four sites, `/v1/messages` routing, protocol mismatch guard |
| [protocol-translation](./protocol-translation.md) | Two-mode design: route-based client format detection, declared-and-probed upstream formats, event-union conversion, Gemini wire codec, request IR |
