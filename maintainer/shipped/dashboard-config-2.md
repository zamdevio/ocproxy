# Dashboard config — slice 2: tokens (2026-12-28)

Phase: [`../phases/dashboard-config.md`](../phases/dashboard-config.md). One control module
owns API tokens; the CLI and the dashboard API both call it, so they accept, refuse, and
audit the same things.

- **Control module.** `apps/cli/src/token-control.ts` holds list, get, add, update,
  rename, rotate, remove, and audit reads. It throws `ControlError` and never prints.
  `addToken` owns the one upstream default: the configured default upstream, else every
  enabled one, leaving out `opencode-free` when others exist. `applyPatch` validates
  upstreams (known, at least one), expiry, scopes (`proxy`), protocol, rpm and body cap
  (whole numbers above 0, or null to clear), and tools mode. Updates audit only the
  fields that changed; add, rename, rotate, and remove audit too.
- **CLI.** `commands/token.ts` goes through the module via `controlOrFail`. `token
  update` takes protocol, upstreams, expiry, rpm, allow/deny, body cap, and tools mode
  (`--rpm none`, `--max-body none`, `--tools-mode default`, bare `--allow`/`--deny`
  clear); with no flags it refuses. `token audit [name] --lines n`. `policy token set`
  shares the same flag parser (`tokenPatchFromFlags`) and update path.
- **API.** `commands/tokens-api.ts` serves `/api/tokens` (list, create), `/api/tokens/:name`
  (get, patch, delete), `/rename`, `/rotate`, `PATCH /api/policies/tokens/:name`, and
  `GET /api/audit`. `ControlError` maps to 400, or 404 for "not found". Old response
  shapes stay (`clients` key on list, `{ ok, client }` on the policy patch). `ui-api.ts`
  delegates by path and lost its inline token routes.
- **Dashboard.** API Tokens has Edit (name, protocol, upstreams, expiry, rpm, body cap,
  allow, deny, tools mode; sends only changed fields, renames last), History (one token,
  newest first), and Audit log (everything). Create with nothing picked says what it
  will do and the toast names the upstreams it got.
- **Bug from slice 1 fixed.** Dashboard create with no upstreams stored none; it now
  gets the same default as `token add` and reports `upstreams_defaulted`.
- **Audit history follows renames.** `readAudit(name)` walks back through
  `token.renamed` rows, so History after a rename still shows the token's earlier life.
  An old name reused by a new token later is not mixed in.
- **Tests sealed off from the real home.** Some tests resolved paths from the live
  `OCPROXY_HOME` and wrote inspector, proxy log, usage, and audit rows into
  `~/.local/{share,state}/ocproxy`. Each package's `bunfig.toml` now preloads
  `scripts/test-home.ts`, which points `OCPROXY_HOME` at a temp dir, clears the
  per-directory overrides, and removes the dir after the run. Rows written by earlier
  runs (`client: "test"`, `model: "test-model"`, `opencode-free-identity` audit lines)
  are still in the real home; they were not touched.

**Verified live** with the rebuilt global CLI on an isolated home (port 7497):
- CLI: `token add` with no upstreams got `paid, spare` (defaulted); a typo'd upstream
  warned and was dropped; `update --rpm none --allow --max-body none --tools-mode
  default` cleared everything; `--rpm 0`, `--protocol grpc`, and an empty update were
  refused; rename; `token audit web-edited` showed created, updates, and both renames.
- API: create with no upstreams → defaulted; legacy `/api/clients` create; unknown
  upstream 400; PATCH rpm/protocol/`12h`; negative body cap 400; legacy policy PATCH;
  rename and clash; audit by name.
- Browser: Edit changed rpm, deny, tools mode and renamed `web1b` → `web-edited`
  (config matched, untouched fields kept); History and Audit log listed the rows; Create
  with nothing picked showed the note and toasted "upstreams: paid, spare (default)".
