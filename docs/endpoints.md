# Endpoints

One unified server (default `127.0.0.1:7410`, `ocproxy service start` or
`ocproxy pair start`). Clients hit **`/v1`**. Registered workers are **backends** the
primary may hop to under a stored enrollment token (provider-first mesh). There
is no separate pool path.

All JSON errors look like `{ "error": string }`.

## Unified server (`ocproxy service start`, one port)

| Method | Path | Notes |
|--------|------|-------|
| GET | `/health` | `{"ok":true}` only |
| GET | `/api/node-info` | Public callers get `{ host_id }` only. A node-session bearer token also returns `{ os, arch, hostname, user }` for `nodes probe` |
| POST | `/api/pair/mint` | Loopback only. CLI callers send the local control secret; a signed-in local dashboard session can mint too |
| GET | `/v1/usage` | Usage rollup for the calling API token (`usage` scope; `?since=7d`). Own rows only — totals, by-client, by-provider, by-day. A `proxy` token is refused with 403, a `usage`-only token cannot call the proxy |
| * | `/openai/v1/*`, `/v1/*` | OpenAI-style data plane; may hop to a registered node under the stored node token |
| * | `/anthropic/v1/*` | Anthropic data plane |
| * | `/gemini/v1beta/*`, `/google/v1beta/*` | Google data plane |
| * | `/<provider>/v1/*`, `/<provider>/<format>/*` | Force a provider by path (e.g. `/opencode-free/v1/...`) |
| GET | `/?pair=<nonce>` | One-time pairing link: session cookie + redirect to `/`; second use redirects to `/login` |
| GET | `?token=<dashboard token>` | Signs in on any path (including `/login`), sets the session cookie, redirects, and strips the token from the URL |
| GET | `/`, SPA assets | Dashboard (session-protected; login page otherwise) |
| GET/POST | `/login` | Login form / sets the session cookie. Accepts `?token=`; the page explains both sign-in paths (`ocproxy pair rotate`, `ocproxy pair token --new`) |
| GET | `/favicon.svg`, `/apple-touch-icon.png`, `/inter.woff2`, `/theme.js` | Login chrome. Served without a session. Other SPA assets stay session-protected |
| POST | `/logout` | Drops the session |
| GET | `/metrics` | Prometheus text, only when `ui.metrics` is true |

### Data plane

Auth: `Authorization: Bearer <API token>`. Scope is **`proxy`** (the only
scope). Expiry, allow/deny lists, and rules apply on the machine that receives
the request.

Optional debug header on primary `/v1`:

| Header | Values |
|--------|--------|
| `x-ocproxy-pin-node` | omit / empty = **auto mesh**; `local` = local providers only; `<nodeName>` = prefer that worker when hopping |

CORS applies to the data plane, `/health`, and `/api/node-info`.
`OPTIONS` preflight returns `204` without authentication and sets
`Access-Control-Allow-Methods`, `Access-Control-Allow-Headers`, and
`Access-Control-Max-Age: 86400`. Allow-Headers includes `X-Goog-Api-Key`,
`Anthropic-Version`, and `Anthropic-Beta`. Expose-Headers includes
`x-ocproxy-reason`. An empty `cors_origins` list (the default)
reflects the request `Origin`, or `*` when the request has no origin.
`OC_PROXY_CORS_ORIGINS` adds comma-separated origins. A non-empty list sets
`Access-Control-Allow-Origin` only when the request origin matches, or when
the list contains `*`. Reflected origins also set `Vary: Origin`. Credentials
are not allowed cross-origin.

Every provider has a lowercase alphanumeric `id` auto-derived from its name
(`My OpenAI` → `myopenai`), unique across providers. A model field of
`<id>:<model>` routes to that provider directly, so clients can distinguish two
providers offering the same model name when a token can access both. Legacy
configs get IDs automatically on load; `ocproxy provider add|set --id <id>`
overrides the derived value and `provider list|get` shows it.

`POST /api/tokens` accepts `{ name, upstreams?, expires?, protocol? }`. With
no providers the token gets the default provider, else every enabled one
(leaving out `opencode-free` when others exist), the same rule as `token add`;
the response says so with `upstreams_defaulted: true`. Names are
matched case-insensitively to configured providers. An unknown name returns
`400` with the available providers and a close-match suggestion when the
value looks like a typo. `expires` takes `never`, an ISO date, or `30d` /
`12h` / `30m`; anything else is a `400`.

- Status: `400` no provider/model, `401` bad or expired token, `403` model or
  rule denied, disabled provider, or missing scope, `413` body over the cap,
  `429` rate/concurrency limit (with `Retry-After`), `500` bad config/provider,
  `502` provider failure, `508` loop detected.
- Disabled providers return a clear 403 naming the provider and the enable
  command; a client whose providers are all disabled gets the same on `/models`.
- Streaming responses are passed through unchanged.
- **Local failover:** on `429`, `5xx`, network error or timeout, the request walks the
  client's remaining same-type providers (`failover.enabled` and
  `failover.max_retries` in `config.json`; legacy `data/failover.json` is
  migrated on load); the provider's own error response reaches the
  client when every candidate fails.
- **Mesh failover:** after local candidates are exhausted (or none apply), the
  primary may hop to node backends that still advertise the model. Instance
  cooldown on 429/5xx; whole-node cooldown on unreachable/auth. See
  [Nodes and mesh](./guides/nodes.md).
- Free-lane shaping normalizes tool results to plain strings on both
  `content` and `output`, so agent clients that wrap tool output in an
  envelope stay valid for the gate.

### Dashboard session routes

HttpOnly cookie; mutations need `x-ocproxy-csrf`.

| Method | Path | Notes |
|--------|------|-------|
| GET | `/api/session` | `{ "csrf": string, "local": boolean }` |
| GET | `/api/status` | version, hostname, platform, `os` (`family`, `distro`, `label`), paths, port, services, and `reload_error` when the live config failed to reload. The proxy service is running whenever this route answers. `os.family` is `windows`, `macos`, `linux`, `android`, `ios`, or null. Linux `distro` is a known id such as `ubuntu`, otherwise null |
| GET | `/api/config` | Local-only redacted config; on a broken edit, the last good config plus `_reload_error` |
| GET | `/api/providers` | Provider views (`/api/upstreams` is the older path): `has_api_key` / `has_session` instead of credentials, secret-looking header values as `***`, `default` marked |
| POST | `/api/providers` | Create (`name`, `type`, `base_url`, `api_key`, `session`, `requires_session`, `default_model`, `context_window`, `rpm`, `concurrency`, `headers`); a bad value or a built-in name is a `400` |
| GET/PATCH/DELETE | `/api/providers/:name` | One provider, same rules as `ocproxy provider get\|set\|remove`. PATCH: `null` clears a field (`base_url: null` = adapter default); `api_key` and `session` are write-only (a string replaces, `null` clears, blank keeps); `headers` replaces the set and a `***` value keeps the stored one; `catalog_url` is that provider's model list; `formats` keeps a stored probe verdict for formats that stay declared; `enabled` toggles. Built-ins refuse DELETE |
| POST/DELETE | `/api/providers/:name/default` | Set the default provider / clear it (DELETE refuses when `:name` is not the default) |
| POST | `/api/providers/:name/test` | Probe the models endpoint with the provider's own credentials, custom headers, and configured egress, like `provider test`: `{ ok, status, ms, error? }` |
| GET/PUT/DELETE | `/api/providers/:name/icon` | Custom provider avatar. PUT stores ≤256 KiB of PNG/JPEG/WebP/SVG (magic-byte sniffed) under `data/provider-icons/`; GET serves it (SVG scriptless; 404s cache 60s); DELETE removes it. Custom providers only |
| GET/POST | `/api/nodes` | List / create nodes. Soft-cap default **150**. Responses use `has_token`; the token secret is never returned |
| PATCH | `/api/nodes/:name` | Change URL, label, soft cap, enabled, or replace/clear token |
| POST | `/api/nodes/:name/enable`, `/disable`, `/probe`, `/wake`, `/reset` | Enable/disable, health probe/wake, reset **usage** counters + cooldown (not enrollment) |
| POST | `/api/nodes/probe`, `/wake`, `/reset` | Same actions for every registered node |
| POST | `/api/nodes/enroll` | Primary: add/refresh a node from enrollment JSON (Enroll / scan or paste: `nodes enroll`) |
| DELETE | `/api/nodes/:name` | Remove a node |
| GET/POST/DELETE | `/api/node-links` | Worker: node-session credentials (`nodes rotate`). POST mints a show-once token + enrollment JSON (default expiry 30d). URL path is legacy; product vocabulary is rotate / enroll / Node tokens. |
| POST | `/api/node-links/:name/rotate` | Worker: mint a **new** coexisting node-session token (copies allowlist from `:name`; does not replace older tokens) |
| GET | `/api/sessions` | Dashboard browser sessions: public id, created, last seen, request count, label, current flag, and the session limit |
| POST | `/api/sessions/limit` | `{ max }` from 1 to 50. Saves `ui.session_max` and revokes oldest idle sessions over the limit |
| POST | `/api/sessions/revoke-others` | Revoke every dashboard session except the current one |
| DELETE | `/api/sessions/:id` | Revoke one dashboard session |
| POST | `/api/sessions/revoke-all` | Loopback only: revoke every dashboard session. CLI callers send the local control secret; a signed-in local session can do this too |
| POST | `/api/sessions/revoke-host` | `{ host }`: revoke sessions created on a hostname or `*.suffix`. CLI callers on loopback send the local control secret; a paired session also works |
| GET/POST/DELETE | `/api/tokens` | API tokens. Each view includes `formats` inherited from the token's providers. The reserved playground token is omitted. `/api/clients` is the older path and still works |
| POST | `/api/playground/token` | Dashboard session: create or rotate the hidden playground token and return its secret once to the page |
| GET/PATCH/DELETE | `/api/tokens/:name` | One API token. Views carry `last_used` (epoch ms, throttled ≥60s writes) instead of the removed `status` field. PATCH takes any of `upstreams`, `expires`, `scopes`, `protocol`, `rpm`, `allowed_models`, `denied_models`, `max_body_bytes`, `tools_mode` (`null` clears rpm, body cap, and tools mode); only changed fields are audited |
| POST | `/api/tokens/:name/rename` | `{ to }` — rename an API token; the secret stays the same |
| GET | `/api/audit` | `?name=&lines=` (max 500) — token and provider change log from `state/ocproxy.db`, newest last; with `name`, follows the token through renames |
| POST | `/api/tokens/:name/rotate` | `{ grace_hours? }` (default 24, 0 = none) — rotate an API token; returns `{ token, prefix, grace_expires_at }` |
| PATCH | `/api/policies/tokens/:name` | Token policy (rpm, allow/deny, body cap, expiry, providers, tools mode); `/api/policies/clients/:name` still works |
| PATCH | `/api/policies/providers/:name` | Provider policy (`rpm`, `concurrency`; blank or `null` clears; `enabled`), through the same path as `PATCH /api/providers/:name`. `/api/policies/upstreams/:name` is the older path |
| GET/POST/DELETE | `/api/context` | Context settings, same as `ocproxy context`: GET returns the settings plus `configured`, `strategies`, and `overrides` (tokens with their own settings); POST patches (`max_tokens: null` = provider window; bad values are a 400); DELETE resets. `?token=NAME` reads, patches, or resets that token's override (`null` on a field makes it inherit; a missing token is a 404) |
| GET/POST | `/api/rules` | Ordered rules: list / add (`id`, `action`, `token`, `model`, `rpm`, `max_output_tokens`); a bad or duplicate id is a 400 |
| PATCH/DELETE | `/api/rules/:id` | Edit a rule in place (any add field, `id` renames; `null` clears a limit or a match; only changed fields are audited) / remove it |
| POST | `/api/rules/:id/move` | `{ to }` — move a rule to a position (0 = checked first; clamped to the end) |
| GET/POST | `/api/policies` | Policy board (rules, tokens, providers, nodes) / add a rule (older path; `POST /api/rules` is the current one) |
| DELETE | `/api/policies/:id` | Remove a rule (older path; `DELETE /api/rules/:id` is the current one) |
| GET/POST | `/api/tunnel` | Tunnel state and actions: `start`, `stop`, `rotate`, plus named-tunnel `create`, `use`, `set`, `clear`, `preview`, `dns`, and `route`. `create` with `use` or `hostname` selects the new tunnel. `use`/`set` return the zone check; `use`/`set`/`clear` return `sessions: {revoked, host}` for the previous tunnel's host; `preview` returns the zone, existing records, and the action without changing DNS. `url` is returned only while the tunnel is running |
| POST | `/api/tunnel/install` | Local-only cloudflared presence check. Missing binary returns the install hint |
| GET/POST | `/api/tailscale` | Tailscale status and actions: `serve`, `serve-start`, `serve-stop`, `reset`, `on`, `off`, `rebind`, `widen` (current tailnet IP), `narrow` |
| GET/POST | `/api/cors` | CORS origins: list, add, remove, set, and reset |
| GET/POST | `/api/settings` | Port, host, metrics, all `ui.*` session/expose keys, `timezone`, `tools_mode`. Global `catalog_url` is ignored; set it per provider |
| GET | `/api/storage` | Byte counts for config, usage, inspector traces, media, logs, audit, and `state/ocproxy.db`, plus `inspector_enabled` and `retention` |
| POST | `/api/storage/sweep` | Requires `manage-data`. Removes inspector media folders whose traces are gone |
| POST | `/api/storage/clear` | Requires `manage-data`. `{ store, older_than }` or `{ store, all: true }` |
| GET | `/api/backup` | Backup bundles with availability; `local` is false over a tunnel or tailnet |
| POST | `/api/backup/export` | `{ bundles, password? }` → archive download. Secrets and nodes need a password and the local surface (403 otherwise) |
| POST | `/api/backup/import` | `{ data (base64), password?, only?, apply }`. Returns the plan, or writes it when `apply` is true |
| GET | `/api/usage` | 7-day rollups from `state/ocproxy.db` |
| GET | `/api/logs?name=&lines=` | Log tail (`proxy`, `cloudflared`) |
| POST | `/api/service` | `{ name: "proxy", action: "stop"\|"restart" }`. The reply is sent first; stop then ends the process, restart schedules `ocproxy service restart`. Start is CLI-only because the dashboard is unreachable while the service is down |
| GET | `/api/events` | Server-Sent Events (`text/event-stream`): `{ type: "log"\|"request"\|"health" }` frames; recent snapshot first, 20s heartbeat |
| GET | `/api/models?rich=1[&refresh=1]` | Normalized per-provider model catalog (name, description, pricing, context, capabilities) with cache |
| GET | `/api/models?mesh=1[&refresh=1]` | Merged catalog: `(providerType, modelId)` → local + node backends; probes workers with stored tokens (TTL ~10m; stale keeps last-known) |
| GET/POST/DELETE | `/api/egress` | Egress allowlist (same store as `ocproxy egress`). Empty allowlist = direct. `POST { reset: true }` clears to direct; `POST { replace: { from, to } }` edits one URL |
| POST | `/api/egress/probe` | Probe allowlist targets (or `{ url }` / direct when empty); same check as `ocproxy egress probe` |
| GET | `/api/tokens` | Paged token list (`limit`/`offset`, `total`); node-link tokens are excluded and counted separately. Each view carries inherited `formats` and `last_used` |
| GET/POST | `/api/failover` | Failover config (`enabled`, `max_retries`) in `config.json` — the data plane reads it live |
| GET/DELETE | `/api/inspector` | Recent request traces (timing, headers, body previews, media refs) and `enabled` for capture. `ttfb_ms` is time to first provider byte; `latency_ms` is total time until the body ends. `DELETE` clears traces and media (requires `manage-data`) |
| POST | `/api/inspector/replay` | `{ id }` — local-only; re-sends the captured body to the recorded provider with its own auth; returns the provider's real response. JSON request bodies up to 256 KB are stored whole; larger captures cannot be replayed and the error says so |
| GET | `/api/inspector/media/:id/:name` | Streams a captured image/video/audio/PDF blob (inline) |
| GET | `/api/export` | Redacted config as JSON |
| GET/POST/DELETE | `/api/config/key?key=a.b` | Raw config key get/set/unset. Local-only except `storage.retention.*` writes, which require `manage-data`. GET redacts secrets unless `reveal=1` |
| GET | `/api/config/validate` | Validate `config.json` |
| GET | `/api/pair/status` | Dashboard URLs, admin token prefix, local-control flag |
| POST/DELETE | `/api/pair/token` | Requires `manage-tokens`. Mint/set the dashboard admin token (shown once). Custom tokens need 16 characters and store no prefix. Pass `revoke_sessions: true` to end existing dashboard sessions. DELETE clears the token |
| GET/POST | `/api/service/autostart` | Local-only autostart toggle |
| GET/POST | `/api/logs?name=` | Log tail; `DELETE` clears the named log |
| POST | `/api/sessions/revoke-surface` | `{ surface: "remote"\|"cloudflared"\|"tailscale"\|"outside" }` — revoke sessions by surface |
| POST | `/api/sessions/revoke-host` | `{ host }` — revoke sessions by hostname or wildcard suffix |
| POST | `/api/import` | `{ config, replace?, dry_run? }` — merge (default) or replace the config; `***` values keep the current secret at that path. Returns `{ changed, kept, unknown }` where `unknown` lists schema-unknown keys that are dropped; a `***` with nothing to keep is a 400 |

`POST /api/pair/mint` returns `{ nonce, expires_at }` on loopback when the
caller presents the local control secret stored next to the service record, or
when a signed-in local dashboard session is present. `pair` uses it to print
fresh links without restarting the service. CORS applies to the data plane,
`/health`, and `/api/node-info` only.

`ocproxy tunnel rotate` and the dashboard rotate action restart a quick
tunnel and return the new URL. Named tunnels keep their hostname.
`ocproxy pair start`, `pair rotate`, `pair restart`, and `pair url` accept
`--tunnel` to rotate before printing, and `--serve` to point Tailscale serve
at the current port.

## Conventions

- API tokens: `Authorization: Bearer …`.
- JSON in, JSON out for the management API; form posts only for login/logout.
- Secrets are never returned: config output is redacted, tokens are shown once,
  provider views strip credentials. Node enrollment secrets are write-only on
  the primary (`has_token`).
