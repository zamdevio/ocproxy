# Phase: web

`apps/web`: Vite + React + TypeScript. A real application, not a static page,
and it reaches full parity with the CLI: anything a command does, a page can do.

## Stack

- React 18, TypeScript strict, React Router, TanStack Query for server state.
- Typed API client generated from shared schemas in `packages/core`
  (one zod source for CLI, API, and UI).
- Plain CSS with design tokens; dark/light/system theme, persisted.
- Live updates over SSE from the admin API (status, logs, nodes).

## Pages and CLI parity

| Route | Mirrors | Notes |
|-------|---------|-------|
| `/overview` | `status`, `usage` | health, tunnel URL, traffic, errors |
| `/clients` | `token`, `policy client` | create, rotate, expire, limits, rules |
| `/upstreams` | `upstream` | add, test connection, default, weights |
| `/policies` | `policy` | ordered rule editor with a test box |
| `/models` | `models` | catalog per upstream, refresh, aliases |
| `/nodes` | `nodes` | probe, wake, enable, cooldown, soft caps |
| `/egress` | `egress` | list, probe, cooldown state |
| `/expose` | `expose`, `tailscale`, `tunnel`, `cloudflare` | one place for reachability |
| `/logs` | `logs` | live tail, filters, delete ranges, download |
| `/usage` | `usage` | charts per client/upstream, quotas |
| `/context` | context phase | budgets, strategies, scenario routing |
| `/settings` | `config` | validated editor, export/import, sessions |
| `/playground` | none | send a test request as a chosen client |

## UX rules

- Every destructive action asks for confirmation and shows what changes.
- Secrets are shown once with a copy button, then masked.
- Forms validate with the same zod schemas as the server.
- Empty, loading, error, and offline states exist for every page.
- Keyboard: command palette (`ctrl/cmd+k`), `g` then letter navigation.
- Accessible: labels, focus order, contrast, reduced motion.
- Responsive down to a phone width, since tailscale makes phone access likely.

## Serving

- Dev: `pnpm web:dev` with a proxy to the admin API.
- Production: `apps/web/dist` is copied into the CLI artifact as `dist/web`;
  `ocproxy ui` serves it with no repo clone.
- If `dist/web` is missing, `ocproxy ui` says so and prints the fix.

## Auth

See [auth](./auth.md): one-time URL, HttpOnly session cookie, CSRF, admin API
bound to loopback by default.
