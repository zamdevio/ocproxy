# Phase — Console route & page sweep

**Status: PROPOSED (parallel-safe).** A systematic pass over every dashboard route and
every `apps/web` console page: verify intended behavior against the actual frontend↔CLI
contract, fix the mismatches, and improve what the sweep surfaces. This phase is designed
to run **in parallel** with the other open phases — see [Parallel safety](#parallel-safety).

## Goal

Every route the dashboard calls does exactly what the page expects, every page states its
intended behavior in one sentence, and every failure path shows a real error instead of a
silent empty state. Nothing is "typed as `any` and shipped".

## Motivating case: the Tunnel page

The Tunnel page has a solid setup but a reported live failure: the frontend posts
`{ action: "…" }` and the backend still fails. A static contract check says the shapes
align, which means the bug is one level deeper and needs reproduction:

- **Frontend dispatches** (from `apps/web/src/pages/Tunnel.tsx`): `start`, `stop`,
  `rotate` (+`quick` when a named tunnel is configured — the confirm-guarded
  "replaces named" path), `create`, `use`, `set`, `dns` (+`force`), `clear`, `preview`.
- **Backend switch** (`apps/cli/src/commands/ui-api.ts`, `POST /api/tunnel`): `use`,
  `set`, `clear`, `preview`, `create`, `dns`/`route`, `start`, `rotate`, `stop`. Every
  frontend action is covered; the `default` arm returns a 400 listing the valid actions.
- **Response shapes the page reads**: `res.url`, `res.sessions.{revoked,still_valid}`,
  `res.unchanged` / `res.overwritten` (dns), `res.zone.ok === null` (zone check) — all
  exist in `tunnel-hostname.ts` / `tunnel-control.ts`. `GET /api/tunnel` returns
  `tunnelState(ctx)` which includes `configured_mode`, `mode`, `connections`, `tunnels`,
  `logged_in` — the page reads all of these.
- **Suspects for the live failure** (reproduce in the tunnel slice):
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

Every frontend path has a backend handler (verified path-by-path — no 404 gaps), but the
handlers live across **seven files** with no single route table:

| Handler file | Owns |
|---|---|
| `commands/ui.ts` | `/api/events` (SSE), `/api/session`, `/api/sessions`, `/api/pair/mint`, `/metrics`, `/login` |
| `commands/ui-api.ts` | `/api/status`, `/api/usage`, `/api/tunnel`(+`/checks`), `/api/tailscale`, `/api/expose`, `/api/models`, `/api/audit`, `/api/node-links`, `/api/nodes/*`, `/api/policies/*` |
| `commands/data-api.ts` | `/api/config`, `/api/settings`, `/api/service`, `/api/failover`, `/api/inspector`, `/api/export`, `/api/import` |
| `commands/rules-api.ts` | `/api/rules` |
| `commands/egress-api.ts` | `/api/egress`(+`/probe`) |
| `commands/settings-api.ts` | `/api/config/key`, `/api/config/validate`, `/api/service/autostart`, `/api/tunnel/login`, `/api/tailscale/login`, `/api/pair/status`, `/api/pair/token` |
| `commands/backup-api.ts` | `/api/backup/export`, `/api/backup/import` |

Consequences the sweep must fix:

1. **No canonical inventory.** Slice 0 produces the table below (method × path × auth ×
   handler × response shape) and keeps it in this file as the contract of record.
2. **No end-to-end types.** Most `api.ts` calls are `apiFetch<any>`; the pages read
   untyped JSON. The sweep types the shared contract (one module owned by the sweep,
   imported by `api.ts`) so mismatches become type errors.
3. **No contract tests.** After typing, each route gets a bun test that calls the handler
   with a stubbed `CliContext` (same pattern as the existing `*-api.test.ts` files) and
   asserts the response shape the frontend expects. A failing action then fails a test,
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
| Tunnel (Exposure) | cloudflared setup/run | `getTunnel`, `getTunnelChecks`, `controlTunnel` | **the motivating case** — reproduce first |
| Tailscale (Exposure) | Tailnet serve/login | `getTailscale`, `controlTailscale` | same action-switch pattern as tunnel |
| Settings (System) | Sessions TTL, autostart, CORS, import/export | `getSettings`, `saveSettings`, `getAutostart`, `getCors`, `saveCors`, `exportConfig`, `importConfig`, `getStatus` | — |
| Config (System) | Raw JSON view + validate | `getConfig`, `setConfigKey`, `validateConfig`, `importConfig` | key selector accessibility (landed in `af7fa99`) |
| Backup (System) | Backup/restore | `exportBackup`, `importBackup` | — |

Also verified but not page-bound: `/api/pair/mint` (loopback pair flow), `/api/events`
(SSE hub for logs + inspector), `/metrics` (opt-in via `ui.metrics`), `/api/session`
(CSRF issuance), `/api/service` (start/stop/restart from the header).

## Known CLI bugs this phase should absorb

From [`console-ui.md`](./console-ui.md) — small, independent, can ride with any slice:

1. `pair start`/`rotate` port selection ignores the running service record
   (`pair.ts` ~line 213) while `pair url` honors it.
2. `pair rotate` help text says "no restart" but the rebind path restarts.
3. `pair` silently widens the bind to `0.0.0.0` without printing it.

## Work order

- **Slice 0 — contract of record:** the route table above becomes exhaustive (every
  method on every path, auth surface, response type). The typed API module lands in
  `apps/web/src/api-types.ts` (or similar) and `api.ts` adopts it.
- **Slice 1 — contract tests:** handler-level tests per route family, asserting the
  shapes the pages read; the Tunnel reproduction is the first test written in red.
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

This phase is safe to run alongside `dashboard-config`, `protocol-translation`, and
`port-conflict`:

- **File ownership.** The sweep owns `apps/web/**` and the dashboard API handler files
  (`commands/*-api.ts`, `commands/ui.ts`). The other phases own `packages/proxy/**` and
  the CLI control modules they are named for. Overlap is limited to `commands/ui.ts`
  (sessions/pair/events) — coordinate there if dashboard-config slice 6+ touches it.
- **Shared file rule.** `apps/web/src/api.ts` is append-friendly: sweep adds typed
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
