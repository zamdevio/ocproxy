# Phase: web

`apps/web`: Vite + React + TypeScript. A real application, not a static page,
and it reaches full parity with the CLI. This is a slice plan, not just "make
it work".

## Stack

- React 18, TypeScript strict, TanStack Query for server state.
- Typed API client generated from shared zod schemas in `packages/core`
  (one source for CLI, API, and UI).
- Plain CSS with design tokens (no UI framework) so the bundle stays small and
  the look is ours. Tiny local components, not a component library.
- Charts are small inline SVG (sparkline, bars), no chart dependency.
- Live updates over SSE from the admin API (status, logs, nodes).

## Slices

Each slice ends with typecheck, lint, build, a screenshot check, and a commit.

### W1 · Foundation and theme
- Tokens: colour (surface, text, muted, border, accent, success, warn, danger),
  spacing scale, type scale, radii, shadows, motion durations/easing.
- Dark, light, and system themes; `data-theme` on `<html>`; persisted choice;
  no flash on load.
- Base reset, focus-visible ring, selection, scrollbar, reduced-motion media
  query, `color-scheme`.
- Acceptance: both themes readable at AA contrast, no layout shift on toggle.

### W2 · Shell
- App frame: compact top bar with brand mark, primary nav, environment chip
  (local / tailnet / tunnel), and a user menu with logout.
- Responsive: nav collapses to a bottom bar or drawer under 720 px; the
  dashboard must be usable from a phone on the tailnet.
- Command palette (`ctrl/cmd+k`) over commands and pages.
- Toast region and a confirm dialog host.
- Acceptance: keyboard-only navigation works end to end.

### W3 · Primitives
- `Button` (primary, secondary, ghost, danger, icon, loading, disabled),
  `Input`, `Select`, `Switch`, `Badge`, `Card`, `Table`, `Tabs`, `Dialog`,
  `Drawer`, `Tooltip`, `Skeleton`, `EmptyState`, `ErrorState`.
- Every control has a visible focus state, an accessible name, and a disabled
  and loading story.
- Acceptance: a hidden `/kitchen-sink` route renders every variant.

### W4 · Pages (CLI parity)
| Route | Mirrors | Content |
|-------|---------|---------|
| `/overview` | `status`, `usage` | service cards with start/stop, tunnel URL, traffic sparkline, recent errors |
| `/clients` | `token`, `policy client` | create, rotate, expire, limits, rules, copy-once secret |
| `/upstreams` | `upstream` | add, test connection, default, weights |
| `/policies` | `policy` | ordered rule editor with a test box |
| `/models` | `models` | catalog per upstream, refresh, aliases |
| `/nodes` | `nodes` | table with probe, wake, enable, cooldown, soft caps, add/remove |
| `/egress` | `egress` | list, probe, cooldown state, add/remove |
| `/expose` | `expose`, `tailscale`, `tunnel`, `cloudflare` | one place for reachability |
| `/logs` | `logs` | live tail, filters, delete ranges, download |
| `/usage` | `usage` | charts per client/upstream, quotas |
| `/context` | `context` | budgets, strategies, per-client overrides |
| `/settings` | `config` | validated editor, export/import, sessions |
| `/playground` | none | send a test request as a chosen client |

- Every destructive action confirms and shows what changes.
- Secrets are shown once with a copy button, then masked.
- Forms validate with the same zod schemas as the server.
- Empty, loading, error, and offline states exist for every page.

### W5 · Auth UX
- Styled login page (server-rendered form stays the fallback).
- Session expiry notice, logout, CSRF token fetched once and attached to
  mutations, 401 redirects to login without losing the current page.
- First-run flow: if no dashboard token exists, show the generated token once
  with a copy action and a "restart the dashboard" hint.

### W6 · Polish
- Motion: 120–200 ms transitions, no animation on reduced motion.
- Contrast, focus order, labels, landmarks, and `aria-live` for toasts.
- Responsive down to 360 px; tables become cards on small screens.
- Error boundaries with a useful fallback.
- Performance: route-level lazy loading, no layout thrash, bundle budget.

### W7 · Serving and build
- Dev: `pnpm web:dev` proxies `/api` to the dashboard server.
- Production: `apps/web/dist` copied into `dist/web` by `apps/cli/scripts/build.ts`;
  `ocproxy ui` serves it with correct cache headers (hashed assets immutable,
  `index.html` no-store) and a CSP.
- Acceptance: `ocproxy ui` from an installed package serves the dashboard with
  no repo clone.

## API

Dashboard routes are documented in [`../../docs/endpoints.md`](../../docs/endpoints.md).
