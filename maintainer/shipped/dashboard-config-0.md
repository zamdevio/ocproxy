# Dashboard config — slice 0: broken controls (2026-12-28)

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

## Part 2

- **Rotate grace never worked.** `findClient` in `handler.ts` only checked `token_hash`.
  A rotated-out token died at once, from the CLI too. It now also accepts
  `previous_token_hash` until `grace_expires_at`. `token-control.ts`
  (`rotateClientToken`, `expiryOrThrow`) is shared by `token rotate`, `policy client
  --expires`, and the dashboard create/rotate/PATCH routes. Dashboard rotate keeps a 24h
  grace (`grace_hours`).
- **Relative expiry** (`30d`) used to be stored raw, which reads as already expired. It is
  now parsed in every writer; bad values are refused.
- **Upstream types.** `UPSTREAM_TYPES` comes from `UpstreamSchema` (core export). The
  accessor refuses unknown types, and the dashboard lists the real ones. `GET
  /api/upstreams` masks credential-like header values.
- **Settings.** The dashboard idle timeout is entered in hours, and the real 12h default
  is shown (`session_ttl_default_ms`); under a minute is refused.
- **Playground** uses its own `playground` token and re-issues it, instead of deleting
  whatever was named `default`.
- **Clients** leaves node tokens to the Nodes page.
- **Rules.** The model picker reads the per-upstream `/api/models` shape, and limit rules
  send only the limits you set.

**Verified live (part 2)** with the rebuilt global CLI, isolated home, port 7497:
- The old token still resolved during grace; `--no-grace` cut it off (401).
- `--expires 30d` stored a date; `soon` was refused; `--type gemini` was refused.
- Dashboard API: create with `30d`, rotate returned the grace end, PATCH `12h`, and a 5 ms
  TTL got a 400.
- Browser: Playground created `playground`, then re-issued it with no second token. The
  rule model picker listed cached models. A limit rule saved `{rpm: 30}` only.
