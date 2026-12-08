# Phase: web

`apps/web`: Vite + React + TypeScript. Fully interactive dashboard, not a
static page.

## Routes

`/overview`, `/clients`, `/upstreams`, `/policies`, `/tunnel`, `/expose`,
`/logs`, `/models`, `/nodes`, `/egress`, `/settings`.

## Features

- CRUD for clients, upstreams, policies, tunnels, nodes, egress.
- Logs panel: filter by run, file, client, upstream; clear/delete ranges.
- Live model catalog with refresh.
- Start / stop / restart the proxy.
- Dark and light theme, persisted.
- Typed API client; no direct secrets in the browser.

## Serving

- Dev: `pnpm web:dev` (Vite).
- Production: built into `apps/web/dist`, copied into the published CLI's assets
  so `ocproxy ui` works without a repo clone.

## Auth

- HttpOnly cookie set from the one-time `?token=` URL, then redirect to `/` so
  the token leaves the address bar.
- No `ui_` prefix requirement; any sufficiently random token is accepted.
- Same-origin checks and CSRF protection on mutating routes.
