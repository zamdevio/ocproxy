# Console — dashboard configuration, naming, and UI

**Landed 2026-12-28 → 2026-12-31.** Everything the CLI can do is manageable in the
browser, through the same control layer and under the same names, with a consistent
OpenCode Console look. Merged from the original dashboard-config and console-ui
phase docs; all slice receipts are folded into this one file.

## Rules (kept for later dashboard work)

- **Three layers together.** A change lands in the CLI command, the API, and the
  dashboard in the same slice. Writes go through a control module that throws
  `ControlError` and never prints; the CLI calls it through `controlOrFail`, the API
  maps `ControlError` to 400 or 404.
- **Parity both ways.** A dashboard feature the CLI lacks gets a CLI command.
- **One API module per area**, dispatched by path prefix from `api/index.ts`.
- **Page-level choices get one control.** Picking one item out of a list is a single
  header button that opens a chooser; rows keep only actions about that row.
- **Host-level actions stay local-only.** Over a tunnel or tailnet the dashboard shows
  them disabled with the reason.
- **Every UI control has a mock** in `apps/web/src/api/mock/`.
- **Verify through the real server:** unit tests, a test through
  `createUnifiedHandler`, then the rebuilt CLI on an isolated `OCPROXY_HOME` and a
  spare port, plus a browser pass. Every `service`/`pair` command in the test carries
  the same `OCPROXY_HOME`. Pin the working directory for batch edits over file globs.

## Design

Token values come from the OpenCode Console design system (`packages/ui` in
`sst/opencode`, `src/styles/theme.css` and `base.css`), adapted to ocproxy's variable
names. No CSS copied wholesale. Dark: `--bg #101010`, `--surface #1c1c1c`,
`--surface-2 rgba(255,255,255,.059)`, `--ink rgba(255,255,255,.936)`,
`--muted rgba(255,255,255,.494)`, `--rule #282828`,
`--rule-strong rgba(255,255,255,.195)`, `--accent #9dbefe`,
`--hover-fill rgba(255,255,255,.039)`, inverted primary button. Light: `#f8f8f8` /
`#fcfcfc` / `#f3f3f3` / `#171717` / `#666666` (darkened from `#6f6f6f` so 12px muted
copy clears AA on `--surface-2`) / `#e5e5e5` / `rgba(11,6,0,.162)` / `#034cff` /
`rgba(0,0,0,.031)`. Inter Variable self-hosted at weights 440/530/560/670; mono only
for code and IDs. Content cards 12px radius, lists/tables 8px, code insets 4–6px.

## 1. Broken controls (2026-12-28)

- **Config import kept no secrets.** `config-import.ts` is the one import path for
  `ocproxy config import` and `POST /api/import`. Each `***` takes the current value
  at the same path (token hashes, admin token, provider keys and headers, identity).
  A `***` with nothing to keep is a `ControlError`, and nothing is written. The
  dashboard merges by default ("Replace the whole config" to replace), previews with
  `dry_run`, and reports `changed` / `kept`.
- **Context page could not save.** `context-control.ts` holds the strategies and
  defaults from `ContextSchema`, validates, and writes; blank max tokens means the
  provider window; `--max-tokens auto` clears the budget.
- **Sign out kept the session.** The Shell POSTs `/logout` (CSRF) before going to
  `/login`; on failure it says the session is still valid.
- **Client `*` rules never fired.** The rule client field uses the same glob match
  as the model field (`*`, `team-*`, exact names).
- **Rotate grace never worked.** `findClient` in `handler.ts` only checked
  `token_hash`; a rotated-out token died at once. It now also accepts
  `previous_token_hash` until `grace_expires_at`; `token rotate --grace 24` keeps
  the old hash valid for the window.
- **Relative expiry** (`30d`) was stored raw, which reads as already expired. It is
  parsed in every writer (`parseExpiry`); bad values are refused.
- **Provider types** come from the core enum (`UPSTREAM_TYPES`); the accessor
  refuses unknown types, and the dashboard lists the real ones.
- **Settings.** The idle timeout is entered in hours with the real 12h default
  shown; under a minute is refused.
- **Playground** uses its own `playground` token and re-issues it, instead of
  deleting whatever was named `default`. **Clients** leaves node tokens to the
  Nodes page. **Rules** read the per-provider `/api/models` shape, and limit rules
  send only the limits you set.

Verified live on an isolated home (port 7497): export/import round trip kept every
token hash; `--merge` added a token; a `***` for an unknown token was refused; sign
out took `/api/status` from 200 to 401; `*` and `gi*` rules returned 403 "Denied by
rule"; the old token still resolved during grace and `--no-grace` cut it off;
Playground created and re-issued `playground`; a limit rule saved `{rpm: 30}` only.

## 2. Naming — "API token" and "provider"

Two renames, same approach: every label, command, page, and message a person reads
uses the new word; config keys and JSON response keys stay so scripts keep working
(decision D1 in [`../phases/checklist.md`](../phases/checklist.md)).

- **API token (2026-12-28).** The `token` group reads "Manage API tokens";
  `policy token` documented with `policy client` as a hidden alias. Routes
  `/api/tokens` and `/api/policies/tokens/:name` with `/api/clients…` aliased (the
  aliases survive through v0.5.0, then drop). Dashboard page "API Tokens"
  (`#/tokens`), Tunnel (`#/tunnel`), old `#/clients` / `#/cloudflared` / `#/expose`
  links still open them. Scope fallback shows `proxy`. Overview and Usage break
  traffic down "by token". "client" still means the calling app where that is what
  it says (client tools, chat-only clients, `tools_mode: client`).
- **Provider (2026-12-29).** `ocproxy provider` and `policy provider`; `upstream`
  and `policy upstream` stay hidden aliases; `--providers` / `--provider` documented
  flags. Routes `/api/providers*` and `/api/policies/providers/:name` with the old
  paths mapped in `api/aliases.ts`. Data-plane errors and hints say provider
  (`ocproxy provider enable …`, `<provider>:<model>`, `/<provider>/v1/*`).
  Dashboard nav **Providers** at `#/providers` (`#/upstreams` aliased);
  `Upstreams.tsx` → `Providers.tsx` and friends; Policies tab `type=providers`;
  labels updated on Tokens, Models, Overview, Usage, Inspector, Nodes, Sessions,
  Failover, Context, Playground, and `FormatEditor`. Models labels the vendor
  separately from the configured provider. Docs, help snapshots, and completions
  use the new names; `apps/cli/src/dashboard-naming.test.ts` fails when "upstream"
  reappears in dashboard copy or CLI help.

## 3. Tokens and providers through one control layer

- **`token-control.ts`** holds list, get, add, update, rename, rotate, remove, and
  audit reads; throws `ControlError`, never prints. `addToken` owns the one provider
  default: the configured default provider, else every enabled one (leaving out
  `opencode-free` when others exist), reported as `upstreams_defaulted`.
  `applyPatch` validates providers, expiry, scopes (`proxy`), protocol, rpm and
  body cap (whole numbers above 0, or null to clear), and tools mode. Updates audit
  only changed fields; add, rename, rotate, and remove audit too. CLI `token
  update` does all fields in one call (`--rpm none`, `--max-body none`,
  `--tools-mode default`, bare `--allow`/`--deny` clear); with no flags it refuses;
  `policy token set` shares the same flag parser. Audit history follows renames
  (`readAudit` walks `token.renamed` rows); an old name reused later is not mixed
  in. Tests were sealed off from the real home (`bunfig.toml` preloads
  `scripts/test-home.ts`).
- **Provider accessor** (`packages/core/src/upstream-accessor.ts`): fields take
  `null` to clear (`baseUrl: null` = adapter default, refused for
  `openai-compatible`); whole-number checks for context window, rpm, concurrency;
  header names and line breaks checked; empty updates and names with spaces or `/`
  refused. `headers` replaces the set, and a `***` value keeps the stored one, so a
  masked read can be edited and saved. Different providers may share a base URL
  (two providers on one gateway with different credentials), while name and
  built-in checks stay. `upstream-control.ts` adds the masked list/get view
  (`has_api_key`, `has_session`, `default`), add, update (before/after), remove,
  enable, set/clear default, and `testUpstream` shared by CLI and API. Dashboard:
  Edit dialog (API-key replace/remove, session, context window, rpm, concurrency,
  enabled, custom headers where hidden values stay hidden), Test button (toast plus
  latency or "unreachable" in the row), one Default button opening a chooser (free
  lane shown but not selectable, "No default" included). Fixed: the `default` badge
  never showed and Set Default showed on the default.

## 4. Policies and context

- **Rules control** (`rules-control.ts`): add, update (including an id rename),
  move, remove, and list over `config.rules`. Globs (`*`, blank, `null`) mean any;
  limit rules require `rpm` and/or `max_output_tokens`, and non-limit rules drop
  `limit`. Every write is audited (`rule.created|updated|moved|removed`).
  CLI: `policy rule add|set|move|rm` (`remove` alias), `--rpm none` /
  `--max-output none` clear a limit, `--to N` moves a rule.
- **Context control**: per-token overrides (`get/set/reset`, `listTokenContexts`);
  `inherit` drops just that field, `reset --token` drops all. `node_link` clients
  are not valid token targets. API owns `/api/context` and `?token=NAME`.
- **Dashboard.** Rules extracted into `PolicyRules.tsx`: add/edit dialog with
  free-text token/model globs, one Reorder button opening a single order dialog,
  and remove. Context gains "use provider window" and `ContextOverrides.tsx` for
  per-token settings. Older `POST /api/policies` and `DELETE /api/policies/:id`
  still work.

## 5. Nodes and egress

- **`nodes-control.ts`**: read/write, `publicNode`, `nodeCounts`, add, enroll,
  update, remove, enable/disable, `resetNodes` (soft-cap usage + cooldown, not
  credentials), probe health, `fingerprintHost`. One add/enroll/set behaviour:
  name-clash rule, `host_id` dedupe, token list (prefix only in public views),
  audit on every mutation.
- **`egress-control.ts`**: list, add, remove, replace, reset, probe. Empty
  allowlist stays stored as `"direct"` and returns as `[]`; one probe path for CLI
  and API; `egress set --from URL --to URL` replaces one target.
- **Dashboard.** `Nodes.tsx` replaces per-row Reset buttons with one header
  **Reset** button opening a chooser ("All nodes" or one node), following the
  page-level choice rule.

## 6. Configuration parity (2026-12-29)

Dashboard bugs BUG-004 and BUG-014–025 landed first, then the CLI/API/dashboard gaps:

- Settings form includes `ui.expose`; `ocproxy settings show|set` over
  `control/settings.ts`. Sessions page can revoke every dashboard session
  (local-only). Dashboard token mint, set, and clear through `control/pair.ts`.
- Tunnel create-and-use is one action; cloudflared install is a local-only presence
  check with the CLI's hint. Tunnel list/create and Tailscale serve reset live in
  their control modules.
- Schema 6 drops unused `nodes`, `expose`, `ui.port`, and `proxy_token`; `/api/expose`
  is gone. Host-level dashboard controls stay visible and disabled on remote surfaces.
- Parity table: [`../systems/dashboard.md`](../systems/dashboard.md).

## 7. Console look (2026-12-29)

Core restyle merged `b7544e9`, then the final pass:

- Every view uses the shared page header: H1 20px/670 + one-line muted description.
- Login page restyled to the console tokens and Inter, with favicon and
  apple-touch icon; `/favicon.svg`, `/apple-touch-icon.png`, `/inter.woff2`, and
  `/theme.js` are public so login can load them. Hashed assets stay session-protected.
- Anti-flash colors in `stampTheme` and `theme.js`: `#101010` / `#f8f8f8`.
- Table rows: header cells de-monoed and sentence-cased on the weak hairline; body
  rows use the 4% hover fill; padding 10–12px. Accent chips tinted (`accent/15` bg +
  accent text). Light muted `#666666` for AA. Dark focus ring a softer accent mix;
  reduced-motion disables animation/transition globally; light scrollbar styled.
- One 11px hairline sentence-case chip for provider, node, tunnel, and Tailscale
  states. Playground and Inspector keep mono for code and payloads; counts and
  timings use Inter tabular numbers. Stat numbers demoted from mono to Inter
  tabular. Favicon (`favicon.svg`), per-view `document.title`, meta description,
  and dual `theme-color` metas landed. The mobile More drawer follows the sidebar
  groups.
- Sidebar grouped **Monitor / Routing / Access / Exposure / System** with
  sentence-case 11px labels; collapsed mode shows hairline separators; a search
  pill under the brand opens the command palette. Dialogs: flat header, 12px
  radius, hairline border, `Esc`. Toasts: status dot instead of a color bar.
  Empty states: solid raised card, primary-button CTA.
- Close-out: a live browser pass covered unauthenticated `/` → `/login`,
  `/health`, every sidebar page (including the `#/upstreams`, `#/clients`,
  `#/cloudflared` aliases), Providers → Add Provider, Settings → `ui.expose`,
  light theme, and the mobile More drawer. The production service on
  `127.0.0.1:7410` was then rebuilt and restarted on the same bundle.

## 8. Console controls (2026-12-30)

- **Quieter chrome:** the header Command Menu button removed (Ctrl+K stays); sidebar
  Light/Dark and Cmds buttons removed; the header theme control and sidebar Logout
  stayed.
- **Config deep links:** token and provider keys on the Config page are read-only;
  Edit opens `#/tokens?item=` / `#/providers?item=` (spaces work), the destination
  opens that item's edit dialog, a missing name is skipped, and `item` is dropped
  from the address bar. Secrets stay hidden.
- **Toggles and Settings autosave:** checkboxes became toggles; Settings switches
  save on change, stay disabled until the server answers, and roll back on failure.
  Save Settings remains for port, host, session limits, and tools mode.

## 9. Dashboard pass (2026-12-30)

- **Toasts:** at most 3; a new toast drops the oldest. Later (2026-12-31) the
  countdown holds on pointer enter/down or focus and restarts on leave.
- **Tools mode copy:** Settings explains the three modes in one short paragraph
  under Global tools mode, with an OpenCode free-lane badge.
- **Timezone:** `ui.timezone` is an IANA zone or unset; unset follows the browser's
  local zone; UTC listed first. One formatter reads the setting; Overview day
  labels, token expiry, sessions, and inspector times use it. Usage files stay
  keyed by UTC day.
- **Overview:** Traffic over time is a labeled bar chart with request and error
  counts including empty days (bars got a used track height so columns paint —
  BUG-053). Provider share and traffic-by-token sort by request count and link to
  Usage; cards share heights with traffic and without.
- **Header profile:** Logout moved out of the sidebar into a profile menu with
  machine hostname, OS icon (known Linux distro mark when `/api/status` reports
  one), version, bind, port, and a theme submenu (system/light/dark, stored in a
  `theme` cookie with `theme_resolved` so a dark reload paints dark before first
  paint). Ctrl+K stays.
- **Tokens and Providers rows:** Edit and Rotate/Test visible, Disable / Remove /
  History in a 3-dot menu; built-in providers keep no Delete.
- **Models and playground:** Models shows the cached catalog first and refreshes in
  the background; the details drawer dims instead of blurring. Try in Playground
  opens `#/playground?playground=true&provider=<name>&model=<id>` and the page
  selects that model. The dashboard uses a hidden `playground` credential (omitted
  from `token list` and the API Tokens page), created when missing and rotatable;
  the raw token is never written into the URL.

## 10. Polish 0 (2026-12-31)

- **Config page:** key editor in a dialog (Set, confirmed Unset, read-only with
  `Edit on {page}` redirect for managed keys); token/provider cards dropped.
- **Import dry-run:** git-style hunk diff (`apps/web/src/lib/diff.ts` +
  `DiffView.tsx`) in a wide dialog; unknown schema keys detected server-side
  (`/api/import` returns `unknown`), shown as a warning banner, dropped on import.
- **Backup restore:** a wide dialog previews the file plan (overwrite / create /
  unchanged, sizes) before anything is written.
- **Settings:** Config export card removed (export lives on Config); disk usage
  sizes use B/KB/MB/GB (`formatBytes`); one **Clear data** retention dialog picks
  store (usage/logs/audit/inspector/everything) and window (7d–6mo) with explicit
  loss warnings; each store keeps its own dropdown; Inspector got its own section
  with the capture switch and Clear traces.
- **Inspector header:** Clear + confirm dialog replaced by a **Manage** button that
  opens Settings retention.
- **Data plane / CLI:** replay no longer fails with "captured body is truncated or
  not valid JSON" — JSON request bodies up to `REPLAY_BODY_LIMIT` (256 KB) are
  stored whole (`replayRequestBody`); bigger captures keep the preview and replay
  reports "too large to store whole" (BUG-056). `tools_mode` default changed to
  `client`; `free_lane.harness_prompt` (default on) drops the OpenCode harness
  system prompt when off (`buildFreeBody` accepts `{ harness }`).
- Dialogs stay inside the screen and above the mobile bottom bar; token/provider
  dialogs scroll.

## Bugs found during the UI work

1. Pair subcommands disagreed about the port (`pair url` used the service record,
   `pair start` flags/config). Fixed by BUG-046: `--port`, then the running service
   port, then config.
2. `pair rotate` help said "no restart" while the rebind path restarts; reworded and
   the bind-widen warning added.
3. Pair silently widened the bind to `0.0.0.0`; `service status` surfaces the drift
   and `pair` now warns about existing links (see [`tailnet-bind.md`](./tailnet-bind.md) and [`../shipped/exposure.md`](./exposure.md)).
4. Favicon / apple-touch-icon / head tags — done (section 7).
5. The separate inline-CSS login page — done (section 7).


## Tweaks (2026-12-31)

- **Blocked-surface card.** Server marks the 403 body with `code: 'dashboard_not_exposed'`; the client maps it to `ocp:blocked` + a typed `DashboardBlockedError`, and `ConnectionBanner` renders a full-screen, surface-aware guide (exact Settings toggle + `ocproxy config set` command, `/v1/*` still answers, polls every 4 s and clears when exposure returns).
- **Expose-toggle lock-out safety.** Turning `ui.expose*` off from a remote session opens a confirm dialog spelling out the lock-out risk; local saves go straight through. "Start ocproxy on login" stays local-only.
- **Settings layout + autosave.** Save Settings scoped to the Network & Session card; tools mode + free-lane harness prompt autosave via `saveSwitch`; every other control refreshes from the server `SettingsView` (found during verification: `POST /api/settings` returns `{ok, settings}` — the client unwraps it).
- Follow-ups landed the same day: toast hover/focus holds the countdown (TOAST_HOLD_MS) instead of dismissing; `free_lane.harness_prompt` default flipped to `false` with `tools_mode: 'client'` kept.
- Gate: biome clean, tsc x4, 458 CLI / 50 web tests, build + smoke-artifact; sandbox verified blocked card, data-plane pass-through while blocked, autosave round trip.

## Not doing

- Renaming config keys or the config schema for naming alone.
- Remote access to host-level actions.
- Dashboard features that write config directly instead of through a control module.
- Icon-only Refresh and row-action icons — [`./console-compact.md`](./console-compact.md).
