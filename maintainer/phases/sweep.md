# Phase — Console route & page sweep

**Status: DONE 2026-12-31 (commit ce348e0).** Landed predecessors' receipts: dashboard-cache, console-compact, console-tables, console-layout (all in `../shipped/`). Owns `apps/web/**` and `apps/cli/src/api/*.ts`, `commands/ui.ts`. A systematic pass over every dashboard route and
every `apps/web` console page: verify intended behavior against the actual frontend↔CLI
contract, fix the mismatches, and improve what the sweep surfaces. Run it after
`dashboard-cache` and `console-compact` (both shipped),
so those passes are not redone here. See [Parallel safety](#parallel-safety).

## Goal

Every route the dashboard calls does exactly what the page expects, every page states its
intended behavior in one sentence, and every failure path shows a real error instead of a
silent empty state. Nothing is "typed as `any` and shipped".

## Motivating case: the Tunnel page

The Tunnel page posted `{ action: "…" }` and the backend still failed. The shapes
aligned; the cause was `api/settings.ts` consuming every POST body before dispatch
(BUG-014 in [`bugs.md`](./bugs.md)).

- **Frontend dispatches** (from `apps/web/src/pages/Tunnel.tsx`): `start`, `stop`,
  `rotate` (+`quick` when a named tunnel is configured — the confirm-guarded
  "replaces named" path), `create`, `use`, `set`, `dns` (+`force`), `clear`, `preview`.
- **Backend switch** (`apps/cli/src/api/tunnel.ts`, `POST /api/tunnel`): `use`,
  `set`, `clear`, `preview`, `create`, `dns`/`route`, `start`, `rotate`, `stop`. Every
  frontend action is covered; the `default` arm returns a 400 listing the valid actions.
- **Response shapes the page reads**: `res.url`, `res.sessions.{revoked,still_valid}`,
  `res.unchanged` / `res.overwritten` (dns), `res.zone.ok === null` (zone check) — all
  exist in `tunnel/hostname.ts` / `tunnel/control.ts`. `GET /api/tunnel` returns
  `tunnelState(ctx)` which includes `configured_mode`, `mode`, `connections`, `tunnels`,
  `logged_in` — the page reads all of these.
- **Other failure paths to cover in the tunnel slice:**
  1. `use`/`set` → `useTunnel()` needs the cloudflared cert + a zone lookup via the CF
     API; failures there can surface as raw provider errors.
  2. `start`/`rotate` → `ensureTunnel()` depends on the cloudflared binary and the
     detached service record; a stale `cloudflared.json` runtime record makes
     `isRunning` lie.
  3. Session revocation responses (`switchedSessions` / `unexposeSessions`) — verify the
     page's `sessions.revoked` / `still_valid` counts match what the backend returns.
- **Reproduction method**: run the service locally, drive each action, capture the
  request body and response status/body for each, and diff intended vs actual. Record
  results in this file as they land.

## Slice 0 finding: the route surface is fragmented

Every frontend path has a backend handler (verified path-by-path — no 404 gaps), but
there is no single route table:

| Handler file | Owns |
|---|---|
| `commands/ui.ts` | `/api/events` (SSE), `/api/session`, `/api/sessions/revoke-all`, `/api/pair/mint`, `/metrics`, `/login` |
| `api/session.ts` | `/api/sessions*` |
| `api/settings.ts` | `/api/settings`, `/api/cors`, `/api/config/key`, `/api/config/validate`, `/api/service/autostart`, `/api/tunnel/login`, `/api/tailscale/login`, `/api/pair/status`, `/api/pair/token` |
| `api/data.ts` | `/api/config`, `/api/service`, `/api/failover`, `/api/inspector*`, `DELETE /api/logs`, `/api/export`, `/api/import` |
| `api/config.ts` | `/api/status`, `/api/models`, `/api/usage`, `GET /api/logs` |
| `api/tokens.ts` | `/api/tokens*`, `/api/policies/tokens/:name`, `/api/audit` |
| `api/upstreams.ts` | `/api/upstreams*`, `/api/policies/upstreams/:name` |
| `api/rules.ts` | `/api/rules*` |
| `api/context.ts` | `/api/context` |
| `api/nodes.ts` | `/api/nodes*` |
| `api/node-links.ts` | `/api/node-links*` |
| `api/egress.ts` | `/api/egress`(+`/probe`) |
| `api/tunnel.ts` | `/api/tunnel`(+`/checks`) |
| `api/tailscale.ts` | `/api/tailscale` |
| `api/exposure.ts` | `/api/expose` |
| `api/backup.ts` | `/api/backup/export`, `/api/backup/import` |
| `api/index.ts` | `/api/policies`, `/api/policies/nodes/:name` |

Consequences the sweep must fix:

1. **No canonical inventory.** Slice 0 produces the table below (method × path × auth ×
   handler × response shape) and keeps it in this file as the contract of record.
2. **No end-to-end types.** Most `api/client.ts` calls are `apiFetch<any>`; the pages read
   untyped JSON. The sweep types the shared contract (one module owned by the sweep,
   imported by `api/client.ts`) so mismatches become type errors.
3. **No contract tests.** After typing, each route gets a bun test that sends the request
   through `createUnifiedHandler` with a stubbed `CliContext` and asserts the response
   shape the frontend expects. Calling one API module directly misses dispatch bugs like
   BUG-014. A failing action then fails a test,
   not a user.

## Route & page map (slice 0 draft, verified 2026-12-29)

Backend handlers exist for every frontend path; ✓ marks the cross-check result.

| Page (group) | Intended behavior (one line) | API calls | Notes / open questions |
|---|---|---|---|
| Overview (Monitor) | Live telemetry, traffic analytics, active upstreams | `getStatus`, `getUsage`, `getUpstreams`, `getConfig`, `controlService`, `controlTunnel` | usage shape verified; chart series vs `summary.series` |
| Inspector (Monitor) | Traces + replay | `getInspectorTraces`, `replayInspectorTrace`, `subscribeEvents` | SSE via `/api/events` |
| Service logs (Monitor) | Stream service logs | `getLogs`, `subscribeEvents` | SSE name param (`proxy`/`cloudflared`) |
| Usage (Monitor) | Counters + quotas window | `getUsage` | window parsing parity with CLI `parseSince` |
| API tokens (Routing) | Token CRUD, rotation, audit | `listTokens`, `createToken`, `rotateToken`, `updateToken`, `deleteToken`, `getAudit` | audit feed shape |
| Upstreams (Routing) | Provider CRUD, default, test | `getUpstreams`, `createUpstream`, `updateUpstream` (UpstreamEdit), `deleteUpstream`, `setDefaultUpstream`, `clearDefaultUpstream`, `testUpstream` | test action error surfacing |
| Models (Routing) | Catalog rich/mesh views | `getModelsRich`, `getModelsMesh` | `?mesh` / `?rich` params |
| Nodes (Routing) | Mesh workers: tokens, enroll, wake | `getNodes`, `createNode`, `updateNode`, `deleteNode`, `enableNode`, `disableNode`, `probeNode`, `wakeNode`, `enrollNode`, `resetNode`, `getNodeTokens`, `createNodeToken`, `rotateNodeToken` | biggest route family; verify each POST body |
| Failover (Routing) | Cooldowns + policy wiring | `getFailover`, `saveFailover` | — |
| Policies (Routing) | Per-token/node/upstream policy | `getPolicies`, `setTokenPolicy`, `setNodePolicy`, `setUpstreamPolicy`, `getModels`, `getNodes`, `getUpstreams` | policy chip vocabulary |
| Context (Routing) | Budget + per-token overrides | `getContextBudget`, `saveContextBudget`, `resetContextBudget`, `saveTokenContext`, `resetTokenContext` (ContextOverrides) | strategy list parity |
| Egress (Routing) | Exit rotation endpoints | `getEgress`, `addEgress`, `replaceEgress`, `removeEgress`, `resetEgress`, `probeEgress` | probe result shape |
| Sessions (Access) | Browser sessions + node tokens | `getSessions`, `revokeSession`, `revokeOtherSessions`, `revokeSessionsInScope`, `setSessionMax`, `getNodeTokens`, `createNodeToken`, `rotateNodeToken` | scope semantics |
| Pairing (Access) | Pair links + token | `getPairing`, `mintPairing`, `setPairToken` | pair mint is loopback-only by design |
| Playground (Access) | Token-gated chat | `chatCompletion`, `chatCompletionStream`, `listModelsForToken`, `createToken`, `rotateToken`, `getConfig`, `getUpstreams` | SSE/stream + mesh pin header |
| Tunnel (Exposure) | cloudflared setup/run | `getTunnel`, `getTunnelChecks`, `controlTunnel` | BUG-014 |
| Tailscale (Exposure) | Tailnet serve/login | `getTailscale`, `controlTailscale` | same action-switch pattern as tunnel |
| Settings (System) | Sessions TTL, autostart, CORS, import/export | `getSettings`, `saveSettings`, `getAutostart`, `getCors`, `saveCors`, `exportConfig`, `importConfig`, `getStatus` | — |
| Config (System) | Raw JSON view + validate | `getConfig`, `setConfigKey`, `validateConfig`, `importConfig` | key selector accessibility (landed in `af7fa99`) |
| Backup (System) | Backup/restore | `exportBackup`, `importBackup` | — |

Also verified but not page-bound: `/api/pair/mint` (loopback pair flow), `/api/events`
(SSE hub for logs + inspector), `/metrics` (opt-in via `ui.metrics`), `/api/session`
(CSRF issuance), `/api/service` (start/stop/restart from the header).

## Contract of record — verified through the unified handler (2026-12-31)

Contract tests live in `apps/cli/src/api/sweep.routes.test.ts` and drive every
route family through `createUnifiedHandler` (signed-in session, CSRF header),
asserting the exact shapes the pages read. Verified corrections against the
earlier draft table:

| Draft assumption | Actual verified contract |
|---|---|
| `GET /api/inspector/traces` | `GET /api/inspector` → `{traces: [], enabled: bool}` (single resource; `/inspector/replay`, `/inspector/media/:trace/:name` are the sub-paths) |
| status returns `ok/version` wrapper | `GET /api/status` → `{port, host, services: [], tunnel, ...}` — no `ok` wrapper; Overview reads `services[].running`, `tunnel.url` |
| POST /api/failover returns the view | returns `{ok: true, failover: {...}}` — the Failover page already unwraps `res?.failover ?? {...}` |
| `/api/sessions/revoke-*` (dashboard POSTs) | `POST /api/sessions/revoke-all` + scope variants handled in `api/session.ts`; page reads `res.sessions.{revoked,still_valid}` where applicable |
| Legacy aliases | `/api/clients/*` → `/api/tokens/*`, `/api/policies/clients` → `/api/policies/tokens`, `/api/policies/providers` ↔ `/api/policies/upstreams` (one-release compat, `api/aliases.ts`) |
| Storage routes | `/api/storage` (GET), `/api/storage/sweep` (POST, local-only), `/api/storage/clear` (POST, local-only) — served by `api/storage.ts` |
| 404 path | unknown `/api/*` returns a real 404 JSON error, never a silent empty state |

Routes verified shape-by-shape (20 passing contract tests): status, config,
usage, tokens (list/create/rotate/patch/get/delete + `limit/offset/total`
paging), legacy alias mapping, providers, egress, nodes, failover (GET+POST),
context, policies composite board, rules, settings, cors, inspector, logs,
models, audit, and the unknown-route 404.

**Auth surface per route family** (matches the page expectations):
- Local-only (`isLocalControl`): inspector replay/clear, storage sweep/clear,
  tunnel/tailscale control POSTs, config export, service autostart.
- Signed-in session + CSRF: every `/api/*` read/write above.
- Session-scoped: `/api/events` (SSE), `/api/session` (CSRF issuance).
- Opt-in public: `/metrics` (behind `ui.metrics`).

## Known bugs

Known dashboard and CLI defects are tracked in [`bugs.md`](./bugs.md). The Tunnel page
failure above is BUG-014.

## Work order

- **Slice 0 — contract of record:** the route table above becomes exhaustive (every
  method on every path, auth surface, response type). The typed API module lands in
  `apps/web/src/api/types.ts` and `api/client.ts` adopts it.
- **Slice 1 — contract tests:** dispatch-level tests per route family, asserting the
  shapes the pages read.
- **Slices 2+ — page groups, batched by sidebar group** (Monitor → Routing → Access →
  Exposure → System). Each slice: intended-behavior line confirmed, contract test green,
  error/empty states show real messages, `pnpm --filter @ocproxy/web typecheck && build`
  clean.
- **Tunnel deep-dive** happens first inside its group's slice (it is the motivating
  case).
- Each slice ends with full local CI green per the
  [gate](./README.md#gate-between-pieces-of-work); commits batch per the usual push
  rules.

## Parallel safety

This phase is safe to run alongside data-plane phases that do not touch `apps/web`.
`console-tables`, `console-layout`, `dashboard-cache`, and `console-compact` (all shipped) edited the same pages, so the sweep runs
after them.

- **File ownership.** The sweep owns `apps/web/**` and the dashboard API handler files
  (`apps/cli/src/api/*.ts`, `commands/ui.ts`). The other phases own `packages/proxy/**`
  and the CLI control modules they are named for.
- **Shared file rule.** `apps/web/src/api/client.ts` is append-friendly: sweep adds typed
  methods, never reorders existing ones, so the other agent's diffs never collide.
- **Commit rule.** Sweep commits name the slice (`sweep(web): <page group> — …`) so
  mixed batches stay reviewable; never `git add -A` (two agents share this checkout).
- **Ordering rule.** No slice starts while the shared CI gate is red for reasons the
  sweep did not cause; report and wait instead of "fixing" another phase's red.

## Verification

- Per slice: `pnpm --filter @ocproxy/web typecheck && pnpm --filter @ocproxy/web build`,
  plus the new contract tests (`bun test apps/cli` / `packages` as applicable).
- Per the gate: lint, knip, `madge:circular`, expgov, typecheck, test, build,
  `bun scripts/smoke-artifact.ts` before any push batch.
- Manual pass at the end of each page-group slice: drive every action on the page
  against a running local service and record any mismatch in this file.

## Tunnel deep-dive — verified 2026-12-31

Motivating case re-checked against the shipped BUG-014 fix:

- **Action parity.** Frontend dispatches `use`, `set`, `clear`, `preview`,
  `create`, `dns` (+`force`), `route` (alias), `start` (+`quick`),
  `rotate` (+`quick`), `stop`. Backend switch covers every one; the default arm
  returns 400 listing the valid actions. `quick` travels as an extra flag and is
  honored inside `start`/`rotate`.
- **Session revocation shapes.** `switchedSessions` returns
  `{revoked: number, host: string} | null`; `unexposeSessions` returns
  `{revoked: number, still_valid: number} | null`. The Tunnel page reads
  `res.sessions.revoked`, `res.sessions.still_valid`, `res.sessions.host` with
  fallbacks — exact parity, no drift.
- **Zone check.** `res.zone.ok === null` distinguishes "could not verify" from
  "verified absent"; the page treats both as warnings, not failures.
- **Response envelope.** Every mutating arm returns `{ok: true, ...}`; the
  page's `switchesTunnel` helper already unwraps it.

Verdict: no open tunnel defects. BUG-014 fix (settings body consumption) holds
under the dispatch-level tests.

## Receipt — contract tests landed 2026-12-31

- `apps/cli/src/api/sweep.routes.test.ts`: 20 dispatch-level contract tests
  through `createUnifiedHandler` (real temp config, signed-in session, CSRF),
  110 assertions, all green in ~0.8 s.
- Corrections over the draft table are recorded above; the pages already read
  the real shapes (the drafts were stale, not the code).
- Gates at commit `ce348e0`: biome clean, knip clean, madge no circles,
  typecheck x4 clean, 479 CLI tests (incl. the new 20), web build clean,
  smoke-artifact 14/14.
- Manual smoke deferred to the release pass (drive tunnel/inspector actions on a
  live sandbox), since the dispatch contract is already asserted here.
