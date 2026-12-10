# ocproxy dashboard (`@ocproxy/web`)

The control-room SPA served same-origin by the ocproxy daemon. React 19 +
TypeScript + Tailwind v4 with CSS custom properties for the theme.

## Develop

```bash
pnpm install
pnpm web:dev          # Vite on http://localhost:5173, /api proxied to 127.0.0.1:7410
pnpm web:build        # production build (output is copied into the CLI bundle)
pnpm web:typecheck    # tsc --noEmit
```

`VITE_USE_MOCK=true` runs the app on in-memory mock data (preview without the
daemon). With mock off, all requests are same-origin `fetch` with
`credentials: 'same-origin'`; mutations fetch the CSRF token from
`GET /api/session` and send `x-ocproxy-csrf`; a `401` redirects to
`/login?expired=1`.

## Features

- **Views**: Overview (KPI cards, SVG traffic charts), Inspector (request
  traces: timing waterfall, headers, body previews, media captures, replay),
  Failover, Clients, Upstreams, Models (rich per-provider catalog), Nodes,
  Policies, Context, Expose, Logs (live SSE follow), Usage, Settings,
  Playground (streaming SSE), Egress (editable allowlist).
- **Live push**: `GET /api/events` streams log lines, inspector traces and
  snapshots to the dashboard (EventSource, poll fallback).
- **Theme**: system/light/dark with a pre-paint script (no white flash on
  reload) persisted to `localStorage` and the `theme` cookie.
- **Command palette** (⌘K) with outside-click close; collapsible sidebar
  (Ctrl+B); focus-ring-free inputs.

## Layout

- `src/api.ts` — typed fetch layer (+ mock switch), SSE subscription.
- `src/theme.ts` — theme state and persistence.
- `src/components/` — Shell, CommandPalette, Dialog, Toasts, EmptyState, Icons.
- `src/pages/` — one file per view (Overview, Inspector, Failover, …).
- `src/styles.css` — design tokens (light/dark), buttons, inputs.
