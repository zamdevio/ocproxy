# Phase — Dashboard configuration management (proposed)

**Status: IN PROGRESS (agreed 2026-12-28).** Slices ship one at a time, each with its own
commit, tests, docs, and a line in this status block. Order: slice 0 first, then slices
1–7, then [`protocol-translation.md`](../shipped/protocol-translation.md).

- Slice 0 (broken controls, both parts): **DONE**, receipt
  [`../shipped/dashboard-config-0.md`](../shipped/dashboard-config-0.md). Also found and
  fixed: the rotate grace window was never honoured by the proxy.
- Slice 1 (naming, decision 1 as written): **DONE**, receipt
  [`../shipped/dashboard-config-1.md`](../shipped/dashboard-config-1.md).
- Slice 2 (tokens): **DONE**, receipt
  [`../shipped/dashboard-config-2.md`](../shipped/dashboard-config-2.md). Also fixed: the
  test suite wrote inspector, proxy log, usage, and audit rows into the real home.
- Slice 3 (upstreams): **DONE**, receipt
  [`../shipped/dashboard-config-3.md`](../shipped/dashboard-config-3.md).
- Slice 4 (policies and context): **DONE**, receipt
  [`../shipped/dashboard-config-4.md`](../shipped/dashboard-config-4.md).
- Slice 5 (nodes and egress): **DONE**, receipt
  [`../shipped/dashboard-config-5.md`](../shipped/dashboard-config-5.md).

## Goal

Everything the CLI can create, read, update, or delete is manageable from the dashboard,
through the same control layer, under the same names. Someone who never opens a terminal
can run OCProxy end to end.

## Rules for every slice

- **Three layers together.** A change lands in the CLI command, the control API, and the
  dashboard in the same slice. No dashboard-only logic: writes go through a control module
  (`apps/cli/src/*-control.ts` or a core function) that throws `ControlError` and never
  prints. The CLI calls it through `controlOrFail`; the API maps `ControlError` to 400.
  `backup.ts` / `backup-api.ts` is the reference.
- **Features the dashboard has and the CLI lacks get a CLI command too** (failover,
  inspector replay, rich model catalog), so parity holds both ways.
- **New API routes go in their own module**, delegated by path prefix from `handleApi`.
  `ui-api.ts` (about 1.5k lines) shrinks as slices move logic out; it does not grow.
- **Page-level choices get one control, not a button per row.** Picking one item out of
  a list (the default upstream, and anything like it in later slices) is a single header
  button next to the page's add button that opens a chooser listing the items. Rows keep
  only actions that are about that row (edit, test, remove).
- **Host-level actions stay local-surface only**, like the backup secrets bundles: tunnel
  login, `cloudflare install`, tailscale login, service autostart, pairing-token mint.
  Over a tunnel or tailnet the dashboard shows them disabled with the reason.
- Every UI control has a mock in `apps/web/src/api.ts`. Verification: unit tests, then the
  rebuilt global `ocproxy` against an isolated `OCPROXY_HOME` on a spare port, plus a
  browser pass on the changed page. Full local CI sequence before every push.

## Investigation (2026-12-28)

Read-only audit of `registry.ts`, `commands/*.ts`, `ui-api.ts`, `ui.ts`, and every page.
Backup is the only area at full parity through one shared module.

### Broken today (verified)

| What | Where | Effect |
|------|-------|--------|
| Dashboard config import | `ui-api.ts` `/api/import`; `redactConfig` masks `token_hash` | Export → import writes `token_hash: '***'`: every token and the dashboard admin token stop working |
| CLI `config import` | `commands/config.ts` | Writes `'***'` values while reporting "kept redacted values" |
| Context page | `Context.tsx` strategies `smart_truncate`… | None is in the schema enum; every Save is a 400. Defaults differ from the schema |
| Upstream create | `Upstreams.tsx` type list | Offers `gemini`, `ollama` (invalid); lacks `google`, `openai-compatible`, `opencode-go`, `opencode-console` |
| Rules | `Policies.tsx` client defaults to `*` | Runtime compares names literally: a `*` rule never fires. Model picker expects an array and stays empty. Limit rules always send rpm 60 and 4096 |
| Logout | `Shell.tsx` | Redirects only; the server session stays valid |
| Token rotate | `/api/clients/:name/rotate` | No grace, though the dialog promises one; stale previous-hash fields left behind |
| Relative expiry | UI/API create, `policy client --expires` | `30d` is stored raw; `isExpired` treats it as already expired |
| Settings | `Settings.tsx` | "Session TTL (ms)" shows a 24 h fallback (server uses 12 h) and reads like top-level `session_ttl_ms` (free-lane TTL) |
| Playground | "Use default token" | Deletes and recreates any token named `default` |
| Node session tokens | Clients page | `node_link` clients show up as ordinary tokens; Rotate there skips the grace |

### Missing from the dashboard

- **Tokens:** edit (protocol, scopes, upstreams, expiry, limits in one place), rename,
  rotate with a grace choice, detail view, audit trail.
- **Upstreams:** edit after create (base URL, API key replace, headers, context window,
  session, requires-session), test, clear default.
- **Rules:** edit and reorder (the CLI lacks these too), custom id.
- **Context:** per-token override; clearing `max_tokens` back to the upstream window.
- **Nodes:** enroll with a name, bulk reset, label on mint.
- **Sessions:** revoke by surface, by host, and all.
- **Pairing:** no page; admin-token mint/clear and the pairing URL are CLI-only.
- **Service and data:** autostart, log clear, inspector clear.
- **Tunnel/Tailscale:** `tunnel login`, `create --use` in one step, the `cloudflare`
  binary group, `tailscale login`.
- **Settings:** `ui.session_ttl_remote_ms`, `ui.session_max_age_ms`,
  `ui.revoke_on_unexpose`, `ui.expose`, global `tools_mode`, `catalog_url`.
- **Config:** no way to read or set a key that has no form; no validate.

### Missing from the CLI (dashboard-only)

Failover (`data/failover.json`, no schema, written inline), inspector replay, rich and mesh
model catalogs, egress replace, Tailscale rebind as its own action.

### Service-layer bypasses

Inline in `ui-api.ts` (and often duplicated in the CLI command): token create, delete, and
rotate; three different client-policy writers; upstream policy (bypasses
`accessor.update`); rules; context; CORS; egress (probe duplicated); nodes add, enroll, and
set (different host-id and name-clash behaviour); tunnel create and list parsing; Tailscale
serve and reset in the CLI; `/api/service` shelling out to the CLI; separate config
import implementations; failover; settings and session limit.

### Config keys nothing reads

No runtime reader was found for `upstream_base`, global `allowed_models`,
`defaults.protocol`, `defaults.log_level`, or `nodes.enabled|sticky_ttl_ms|cooldown_ms|
soft_cap_default|retries`. `expose.mode` has no writer. Upstream `weight` is settable in
three places and read nowhere. Each one is wired up or removed by a migration, not given a
form.

### Naming mismatches

| Thing | CLI | Dashboard | Config / API |
|-------|-----|-----------|--------------|
| Tokens | `token` ("client tokens"), `policy client` | "Clients", "Clients & Tokens", "Revoke" | `clients`, `/api/clients` |
| Upstreams | `upstream`, `upstream default` | "Upstream Providers", "Set Default" | `upstreams` |
| Nodes | "Quota-pool nodes", `rm`, `enroll`, `nodes rotate` | "Proxy Nodes", "Remove", "Scan / paste", "Node tokens", "Mint new" | `node_link`, `/api/node-links` |
| Node cap | `--cap` | "Node soft cap" | `softCap` |
| Egress | "Exit rotation" | "Egress Allowlist" / "Egress Endpoints" | `egress` |
| Tunnel | `tunnel`, `cloudflare` | "Cloudflared" | `/api/tunnel`, `/api/expose`, `#expose` |
| Context | "Context budgets and trimming" | "Context Budgeting & Trimming" | `context` |
| Scopes | `proxy` | falls back to "chat" | `['proxy']` |

There is no "downstream" entity. The word only appears as a heading in
`systems/provider-mesh.md`. The "no edit option" gap is upstreams (and tokens).

## Decisions to confirm before slice 1

1. **Canonical word for client credentials:** "token" in every label, CLI summary, and
   doc ("API tokens" as the page title). `policy client` gains a `policy token` alias.
   The config key `clients` and its schema stay (renaming them means a migration for no
   user-visible gain). API: `/api/tokens` with `/api/clients` kept as an alias for one
   release.
2. **Dead config keys:** wire each one or remove it with a migration (default: remove,
   except upstream `weight` if weighted selection is wanted).
3. **Failover home:** move from `data/failover.json` into `config.json` under `failover`
   (one schema, backed up with the `config` bundle), with a migration. CLI `failover
   show|set`. The fallback chain gets an editor or leaves the page.
4. **Raw config access:** a Config page (key list with schema types, get/set/unset,
   validate, import with dry-run diff) for keys without a form, or forms only. Default:
   the Config page, local surface only for secret-bearing keys.
5. **UI improvement — decided after the functional slices.** Once slices 0–6 close the
   functional gaps, decide whether to improve the dashboard further (layout, navigation,
   visual polish). If the answer is no, the current UI stays as it is. **A visual
   redesign is not required for this phase to be complete.**

## Slices (sequential)

0. **Broken controls.** Every row of "Broken today": import restores `token_hash` /
   `ui.token_hash` from the current config, and one config-import function serves the CLI
   and the API (merge and dry-run on both). Context strategies and defaults come from the
   schema. Upstream types come from the core enum. Rules: `*` means any, or the UI sends
   no client; the model picker reads the real shape; limit fields are optional. Logout
   POSTs `/logout`. Rotate goes through `rotateToken` with a grace. `parseExpiry` in every
   expiry writer. Settings TTL label and fallback. Playground asks before replacing
   `default`. `node_link` tokens are listed only under nodes. Could ship ahead of protocol
   translation if wanted.
1. **Naming.** Apply decision 1 across nav, titles, palette, buttons, toasts, CLI
   summaries, help snapshots, and docs. API aliases. Nothing else changes, so later slices
   build on the final names.
2. **Tokens.** `token-control.ts` owns add, get, update, rename, rotate, remove, audit;
   `token`, `policy client`, and the API all call it (the hidden flags `--protocol`,
   `--rpm`, `--allow`, `--deny`, `--max-body`, `--expires` get declared in the registry).
   API Tokens page: edit dialog, rename, rotate with grace, detail, audit view.
3. **Upstreams.** All writes through the upstream accessor, policy included. Edit
   dialog, API-key replace (write-only field), headers editor, test button
   (`/api/upstreams/:name/test` = `upstream test`), clear default. Hidden CLI flags
   declared.
4. **Policies and context. DONE.** `rules-control.ts` with add, edit, move, remove (CLI
   gained `policy rule set|move`), `context-control.ts` including per-token overrides.
   Rule editor and one Reorder dialog; context form with "use upstream window". Also
   dropped the duplicate-base-URL check so providers can share one base URL.
5. **Nodes and egress. DONE.** `nodes-control.ts` (one add/enroll/set behaviour: host-id probe,
   name-clash rule, token list), `egress-control.ts` (one probe; `direct` semantics
   fixed). UI: enroll name, bulk reset, mint label; CLI: `egress set` (replace).
6. **Settings, sessions, pairing, service, data.** Settings form for every `ui.*` key,
   global `tools_mode`, `catalog_url`. Sessions: revoke by surface, host, all. Pairing
   page (local only for mint). Service autostart and log clear; inspector clear (CLI
   already has it) and CLI `inspector replay`. Failover per decision 3. Tunnel login,
   `create --use`, cloudflared binary, tailscale login as local-only actions. Config page
   per decision 4; dead keys per decision 2.
7. **UI decision point** (decision 5). Evaluate with the user. Either a separate UI slice
   list is written here, or this slice is closed as "keep current UI".

## Done when

- A parity table (every CLI operation → API route → dashboard control → control module)
  lives in `systems/dashboard.md` with no empty cells, except host-level actions marked
  local-only.
- No write path in `ui-api.ts` or `ui.ts` skips a control module.
- The labels in the dashboard, CLI help, and docs use one name per entity.
- Every "Broken today" row has a regression test.
- Slice 7 decided and recorded. A redesign is not a completion requirement.
- Receipts per slice in `shipped/`, user docs (`docs/dashboard.md`, `docs/cli.md`,
  `docs/endpoints.md`, guides) updated in the slice that changes them.

## Not doing

- Renaming config keys or the config schema for naming alone.
- Remote access to host-level actions.
- Dashboard features that write config directly instead of through a control module.
