# Dashboard config — slice 3: upstreams (2026-12-28)

Phase: [`../phases/dashboard-config.md`](../phases/dashboard-config.md). Every upstream
write — CLI, dashboard, and both policy paths — goes through the core upstream accessor.

- **Accessor (core).** `UpstreamFlags` fields take `null` to clear (`baseUrl: null` falls
  back to the adapter default; refused for `openai-compatible`). Whole-number checks for
  context window, rpm, and concurrency; weight above 0; header names and line breaks
  checked; an empty update and names with spaces or `/` refused — all before writing.
  `headers` replaces the set, and a `***` value keeps the stored one, so a masked read
  can be edited and saved. `clearDefault()` clears whatever the default is and audits it.
  Update audits only what changed; keys and sessions read `replaced` / `cleared`.
- **Control module.** `apps/cli/src/upstream-control.ts`: list, get (masked view with
  `has_api_key`, `has_session`, `default`), add, update (before/after), remove, enable,
  set/clear default, and `testUpstream` (the probe `upstream test` used, now shared).
- **CLI.** `upstream get`, `upstream default --clear`, `none` clears `--rpm`,
  `--concurrency`, `--weight`, `--context-window`, `--base-url`, `--api-key`, `--session`,
  `--header`. Every field flag is declared in the registry (`--session`,
  `--requires-session`, `--context-window`, `--rpm`, `--concurrency`, `--weight` were
  hidden). `upstream set` with no flags refuses. `policy upstream set` goes through the
  accessor (it wrote raw JSON before and stored `NaN` on a typo) and declares its flags.
- **API.** `commands/upstreams-api.ts` owns `/api/upstreams` (list, create),
  `/api/upstreams/:name` (get, patch, delete), `/default` (POST set, DELETE clear),
  `/test`, and `PATCH /api/policies/upstreams/:name` (old response shape kept). API keys
  and sessions are write-only. `ui-api.ts` lost both inline upstream blocks (1374 → 1255
  lines). Shared `json` / `readBody` / `control` helpers moved to `commands/api-util.ts`;
  `tokens-api.ts` uses them too.
- **Dashboard.** Upstreams gains Edit (base URL, API key replace or remove, session,
  context window, rpm, concurrency, enabled, requires session, header editor where hidden
  values stay hidden) and Test (toast plus latency or "unreachable" in the row). The
  default is chosen with one Default button next to Add Upstream that opens a chooser
  (every provider, the free lane shown but not selectable, and "No default"), not with
  per-row Set Default / Clear Default buttons; the phase rules now say the same for later
  slices. Also fixed: the `default` badge never showed and Set Default showed on the
  default, because the list response had no `default` field.

**Verified live** with the rebuilt global CLI on an isolated home (port 7497):
- CLI: add with two headers and a key; `set --rpm 30 --context-window 64000 --header`;
  `--rpm 0`, `--base-url none` on openai-compatible, `--type gemini`, and an empty set
  refused; `policy upstream set --concurrency 3 --rpm none`; `get` masked the
  Authorization header; `test` against a closed port failed cleanly; `default --clear`;
  audit rows carried no key or header secret.
- API: GET one; PATCH with a new secret header, blank `api_key` (kept), rpm, disable; a
  second PATCH with `***` kept the stored header value; negative rpm 400, unknown 404;
  test, set and clear default, clear on a non-default 400; legacy policy PATCH; bad type
  on create 400.
- Browser: Edit on `paid` showed the hidden header as "unchanged (hidden)", saved rpm 55,
  cleared the context window, added a header, and kept the key and the hidden value
  (config checked); Test on `local` toasted the connect error and marked the row
  unreachable; Clear Default removed the badge.

During the first CLI pass `OCPROXY_HOME` was empty (a shell expansion slip), so two test
upstreams were written to the real config and removed right after; the real default was
unset before and after. The real audit log has those rows.
