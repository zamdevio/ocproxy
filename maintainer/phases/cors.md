# Phase: CORS

Browser callers (the ARTEX web UI, the ocproxy dashboard on another origin,
tunnels, and local dev servers) need to use the data plane from a different
origin than the proxy. This phase makes CORS a first-class, configurable
feature with surfaces in the CLI and the web dashboard — not a hand-edited
config value.

Backend status: implemented. `packages/proxy` answers `OPTIONS` preflight
without auth and attaches `Access-Control-Allow-*` headers to every response;
`cors_origins` (default `[]` = allow any origin) lives in `ConfigSchema` and
can be overridden with `OC_PROXY_CORS_ORIGINS`.

## Goal

- One source of truth: `config.cors_origins` (array of origins, `*` wildcard).
- CLI: `ocproxy cors get|set|add|remove|list|reset` (and `config` integration)
  so origins are managed without editing JSON.
- Web: a Settings page section to view, add, remove, and test origins, with
  the same validation as the CLI.
- Preflight cache (`Access-Control-Max-Age`) and a "test from browser" action.
- Documented security stance: empty list = allow any origin (local-first
  default); non-empty list = strict allow-list; credentials are never allowed
  cross-origin (tokens travel in `Authorization`, not cookies).

## Slices

Each slice ends with typecheck, lint, build, and a commit.

### C1 · Backend (done)
- `ConfigSchema.cors_origins` (z.array of strings, default `[]`).
- `createProxyHandler` wraps responses: preflight `OPTIONS` -> 204 with CORS
  headers, no auth; all other responses get the headers.
- `createUnifiedHandler` applies the same policy to `/health` and dashboard
  routes.
- Env override `OC_PROXY_CORS_ORIGINS` (comma-separated).
- Tests: preflight status/headers, reflected origin, wildcard, disallowed
  origin gets no `Access-Control-Allow-Origin`, streaming responses keep
  headers.

### C2 · CLI surface
- Add `cors` command group: `get`, `set`, `add`, `remove`, `list`, `reset`.
- `cors list` prints one origin per line; `--json` emits `{ origins: [...] }`.
- `cors set <origin...>` replaces the list; `cors add`/`remove` mutate it;
  `reset` restores `[]` (allow any).
- Validate origins with `new URL()`; reject schemes other than http/https and
  origins with paths; accept `*`.
- Hot-reload: changes take effect on the next request (config mtime watcher).
- `ocproxy config set cors_origins '["https://app.example"]'` keeps working;
  `config get cors_origins` reports source (file/env).
- `doctor` reports the effective CORS policy and warns when it is `*` on a
  non-loopback bind.
- Acceptance: `ocproxy cors add https://localhost:8787 && ocproxy cors list`
  round-trips and a preflight from that origin succeeds.

### C3 · Web surface
- Settings page (`/settings`) gains a "CORS origins" card mirroring CLI:
  table of origins, add input with validation, remove button, reset-to-any.
- Show effective policy badge: "Allow any origin" vs "N origins".
- "Test from this browser" button issues a preflight + GET to `/health` and
  reports success/failure inline (uses the dashboard's own origin).
- Empty state explains the security default and links to docs.
- Form uses the shared zod schema from `packages/core` (no duplicated rules).
- Acceptance: adding an origin in the UI is reflected by `ocproxy cors list`
  within one reload, and removing it blocks that origin's preflight.

### C4 · Config and migration
- `ocproxy config` already handles `cors_origins`; add `cors` as a friendly
  alias (`config get cors`).
- Export/import includes `cors_origins`; redaction not needed (no secrets).
- Migration: configs without the field get `[]` (allow any) — already the
  zod default, so no migration step required.
- `config --sources` shows file/env/flag provenance.

### C5 · Docs and security
- `docs/endpoints.md`: document CORS headers on data-plane responses and the
  preflight contract. Done for the current backend.
- README: one line in Quick start or Dashboard section. Done.
- Security note: empty list is permissive by design for local-first use; for
  a public/tunnel surface recommend setting an explicit list; `doctor` warns.
  Security note is in `maintainer/systems/security.md`. `doctor` does not
  report the CORS policy yet.
- Add a short "CORS" subsection to `maintainer/systems/security.md`. Done.

### C6 · Tests
- Unit: origin validation helper (http/https, no path, wildcard).
- Integration: preflight from allowed origin returns that origin; from a
  disallowed origin returns no allow-origin (or `*` only when list empty).
- CLI: `cors` round-trip against a temp config.
- Web: component test for add/remove and badge state (if web test harness
  exists; otherwise manual smoke).
- Regression: existing proxy tests still pass (45/45).

## API

No new HTTP routes are required: CORS is expressed entirely through response
headers and the existing config endpoints. The dashboard's existing
`/api/config` read/write covers the web surface; the CLI uses the config
store directly.

## Open questions

- Should `cors_origins` accept a scheme-less host (e.g. `localhost:8787`) and
  normalize to an origin? Recommend no: require full origin to avoid ambiguity.
- Should credentials be supported for dashboard sessions cross-origin? Recommend
  no: keep tokens in `Authorization` and avoid `Access-Control-Allow-Credentials`.
- Should the data plane echo `Access-Control-Expose-Headers` for rate-limit
  headers? Recommend yes for `retry-after` so browsers can read 429s.
}