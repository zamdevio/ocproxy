# Endpoints

One unified server (default `127.0.0.1:7410`, `ocproxy service start` or
`ocproxy pair`) plus the node-pool gateway on its own port. All JSON errors
look like `{ "error": string }`.

## Unified server (`ocproxy service start`, one port)

| Method | Path | Notes |
|--------|------|-------|
| GET | `/health` | `{"ok":true}` only |
| POST | `/api/pair/mint` | loopback-only control route: mints a fresh single-use pairing nonce (opencode-style; no restart) |
| * | `/openai/v1/*`, `/v1/*` | OpenAI-style data plane, forwarded to the resolved upstream |
| * | `/anthropic/v1/*` | Anthropic data plane |
| * | `/gemini/v1beta/*`, `/google/v1beta/*` | Google data plane |
| * | `/<upstream>/v1/*`, `/<upstream>/<format>/*` | Force an upstream by path (e.g. `/opencode-free/v1/...`) |
| GET | `/?pair=<nonce>` | One-time pairing link: session cookie + redirect to `/`; second use redirects to `/login` |
| GET | `/`, SPA assets | Dashboard (session-protected; login page otherwise) |
| GET/POST | `/login` | Login form / sets the session cookie |
| POST | `/logout` | Drops the session |
| GET | `/metrics` | Prometheus text, only when `ui.metrics` is true |

Data-plane auth: `Authorization: Bearer <client token>`. Token expiry, scopes,
allow/deny lists and rules apply.

- Status: `400` no upstream/model, `401` bad or expired token, `403` model or
  rule denied, disabled upstream, or missing scope, `413` body over the cap,
  `429` rate/concurrency limit (with `Retry-After`), `500` bad config/upstream,
  `502` upstream failure, `508` loop detected.
- Disabled upstreams return a clear 403 naming the upstream and the enable
  command; a client whose upstreams are all disabled gets the same on `/models`.
- Streaming responses are passed through unchanged.

Dashboard session routes (HttpOnly cookie; mutations need `x-ocproxy-csrf`):

| Method | Path | Notes |
|--------|------|-------|
| GET | `/api/session` | `{ "csrf": string }` |
| GET | `/api/status` | version, platform, paths, services |
| GET | `/api/config` | Redacted config; on a broken edit, the last good config plus `_reload_error` |
| GET | `/api/upstreams` | Upstream views (credentials stripped) |
| POST | `/api/upstreams` | Create (built-ins refuse with 409) |
| DELETE | `/api/upstreams/:name` | Remove (built-ins refuse with 409) |
| POST | `/api/upstreams/:name/default` | Set default |
| GET/POST/DELETE | `/api/nodes` | Node registry |
| GET/POST/DELETE | `/api/clients` | Client tokens |
| POST | `/api/clients/:name/rotate` | Rotate a client token |
| GET/POST/DELETE | `/api/context` | Context settings (defaults, patch, reset) |
| GET/POST | `/api/policies` | Ordered rules list / add |
| DELETE | `/api/policies/:id` | Remove a rule |
| GET/POST | `/api/expose` | Exposure state / set mode |
| GET/POST | `/api/tunnel` | Quick-tunnel state / `{ action: "start"\|"stop" }` |
| GET/POST | `/api/settings` | Port, host, metrics, session TTL |
| GET | `/api/usage` | 7-day rollups |
| GET | `/api/logs?name=&lines=` | Log tail |
| POST | `/api/service` | `{ name: "proxy"\|"gateway", action: "start"\|"stop"\|"restart" }` |

`POST /api/pair/mint` is the one unauthenticated admin route (above): it
returns `{ nonce, expires_at }` to loopback callers only, and `pair` uses it to
print fresh links without restarting the service.

## Gateway (`ocproxy gateway start`, default `127.0.0.1:7412`)

| Method | Path | Notes |
|--------|------|-------|
| GET | `/health` | `{"ok":true}` |
| * | any other path | Forwarded to a selected node with that node's token |

- Auth: `Bearer <client token>` from the gateway config (requires the
  `gateway` scope).
- Sticky per client, least-used first, cools a node on `429`/error, retries another.

## Conventions

- Client tokens: `Authorization: Bearer …`.
- JSON in, JSON out for the management API; form posts only for login/logout.
- Secrets are never returned: config output is redacted, tokens are shown once,
  upstream views strip credentials.
