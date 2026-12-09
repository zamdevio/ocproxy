# Endpoints

Three servers, three jobs. All JSON errors look like `{ "error": string }`.

## Proxy (`ocproxy start`, default `127.0.0.1:7410`)

| Method | Path | Notes |
|--------|------|-------|
| GET | `/health` | `{"ok":true}` only |
| * | `/v1/*`, `/openai/v1/*`, `/anthropic/v1/*`, `/google/v1beta/*` | Forwarded to the resolved upstream |

- Auth: `Authorization: Bearer <client token>`. Token expiry, allow/deny lists and rules apply.
- Status: `400` no upstream/model, `401` bad or expired token, `403` model or rule denied,
  `413` body over the cap, `429` rate/concurrency limit (with `Retry-After`),
  `500` bad config/upstream, `502` upstream failure, `508` loop detected.
- Streaming responses are passed through unchanged.

## Gateway (`ocproxy gateway start`, default `127.0.0.1:7412`)

| Method | Path | Notes |
|--------|------|-------|
| GET | `/health` | `{"ok":true}` |
| * | any other path | Forwarded to a selected node with that node's token |

- Auth: `Bearer <client token>` from the gateway config.
- Sticky per client, least-used first, cools a node on `429`/error, retries another.

## Dashboard (`ocproxy pair`, default `127.0.0.1:7411`)

Public:

| Method | Path | Notes |
|--------|------|-------|
| GET | `/health` | `{"ok":true}` |
| GET | `/login` | Login form |
| POST | `/login` | Sets the session cookie |
| GET | `/?pair=<nonce>` | One-time pairing link: sets the session cookie and redirects to `/`; second use redirects to `/login` |

The pairing nonce is minted per `pair` run (5 minutes, single use). Only its
hash reaches the dashboard, through a `0600` runtime file that the dashboard
deletes on load, so a restart invalidates every printed link. The nonce is
never written to config or logs.

Session required (HttpOnly cookie; mutations need `x-ocproxy-csrf`):

| Method | Path | Notes |
|--------|------|-------|
| GET | `/api/session` | `{ "csrf": string }` |
| GET | `/api/status` | version, platform, paths, services |
| GET | `/api/config` | Redacted config |
| GET | `/api/nodes` | Node registry |
| POST | `/api/nodes` | `{ name, url, token?, cap? }` |
| DELETE | `/api/nodes/:name` | Remove a node |
| GET | `/api/usage` | 7-day rollups |
| GET | `/api/logs?name=&lines=` | Log tail |
| POST | `/api/service` | `{ name: "proxy"\|"gateway", action: "start"\|"stop"\|"restart" }` |
| GET | `/metrics` | Prometheus text, only when `ui.metrics` is true |
| POST | `/logout` | Drops the session |
| GET | `/*` | Static dashboard, SPA fallback |

## Conventions

- Client tokens: `Authorization: Bearer …`.
- JSON in, JSON out for the management API; form posts only for login/logout.
- Secrets are never returned: config output is redacted and tokens are shown once.
