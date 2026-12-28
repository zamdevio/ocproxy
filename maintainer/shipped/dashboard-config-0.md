# Dashboard config — slice 0, part 1: four live bugs (2026-12-28)

Phase: [`../phases/dashboard-config.md`](../phases/dashboard-config.md).

- **Config import kept no secrets.** `config-import.ts` is the one import path for
  `ocproxy config import` and `POST /api/import`. Each `***` takes the current value at
  the same path (token hashes, admin token, upstream keys and headers, identity). A `***`
  with nothing to keep is a `ControlError`, and nothing is written. The dashboard merges by
  default ("Replace the whole config" to replace), previews the change with `dry_run`, and
  reports `changed` / `kept`. `config import --merge` / `--dry-run` are now declared flags.
- **Context page could not save.** `context-control.ts` holds the strategies and defaults
  from `ContextSchema`, validates, and writes. Used by `ocproxy context` and
  `/api/context`. The page lists the real strategies; blank max tokens means the upstream
  window. `context set` flags are documented; `--max-tokens auto` clears the budget.
- **Sign out kept the session.** The Shell POSTs `/logout` (CSRF) before going to
  `/login`; on failure it says the session is still valid.
- **Client `*` rules never fired.** The rule client field uses the same glob match as the
  model field (`*`, `team-*`, exact names).

**Verified live** with the rebuilt global CLI on an isolated home (port 7497):
- CLI export/import round trip kept every token hash; `--merge` added a token; a `***`
  for an unknown token was refused.
- Dashboard API: a replace import kept all hashes; every schema strategy saved; a bad
  strategy got a 400.
- Sign out took `/api/status` from 200 to 401, both by curl and in the browser.
- Rules: `*` and `gi*` returned 403 "Denied by rule"; a rule for another name didn't
  fire.

Still open in slice 0: upstream type list, rotate grace, relative expiry, Settings TTL
label, Playground default token, `node_link` tokens in the token list, rule model picker
and limit fields.
