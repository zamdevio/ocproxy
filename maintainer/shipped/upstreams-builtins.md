# Built-in upstream registry and accessor

## Built-in upstream registry (P2.1)

- Built-ins are defined in code (`packages/core/src/config.ts`,
  `BUILTIN_UPSTREAMS`) and merged on load; `opencode-free` is always present.
  It ships disabled — the free lane is opt-in and never a default (`upstream
  default opencode-free` refuses).
- `upstream remove|add opencode-free` refuse with a pointer to disable/set;
  `upstream enable|disable opencode-free` toggle it (any upstream can be
  toggled). Requests to a disabled upstream get a clear 403 with the enable
  hint; disabled upstreams are invisible to model-catalog matching.
- Users override base URL, credential, session and context window with
  `upstream set`; only the user delta is persisted — fields equal to the
  compiled defaults collapse away on write, and the merge restores them on
  load. Verified: remove fails, disabling blocks (403, forced prefix too),
  overriding works.
- Handler regression tests cover the disabled 403 and the enabled pass-through.

## Upstream accessor layer (P2.2)

- `packages/core/src/upstream-accessor.ts` is the one typed door to the
  upstream registry: normalized base URLs (trailing slash stripped, http(s)
  enforced), duplicate name and base-URL detection, typed flags, built-in
  rules (no create-over, no remove, `opencode-free` never a default), and a
  per-upstream health cache (60 s TTL, probe injected by the caller).
- `upstream` CLI and the dashboard API (`/api/upstreams`) both go through it —
  no command hand-edits raw upstream JSON anymore, and the dashboard now
  refuses to create/delete built-ins (409) like the CLI does.
- `upstream test` reports live health and caches the result for 60 s.
