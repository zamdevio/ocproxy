# Checklist

Small features, tweaks, decisions, and cleanup that should not get lost. Defects go in
[`bugs.md`](./bugs.md); multi-slice projects get their own phase doc
([`README.md`](./README.md)).

## How to use

1. Add an item the moment it comes up. One line, with the file or surface when known.
2. Tick it when it lands. Clear ticked items at the end of each batch and note anything
   notable in [`../shipped/README.md`](../shipped/README.md).
3. Decisions stay at the top until the work they describe has shipped, then move into the
   receipt.
4. If an item needs more than one slice, promote it to a phase doc.

---

## Decisions

### D1 — "Upstream" becomes "Provider" (2026-12-29)

Same approach as the client → API token rename
([`../shipped/console.md`](../shipped/console.md), naming section): every label,
command, page, and message a person reads says **provider**.

- Config keys (`upstreams`, `upstream`, `defaults.upstream`) and JSON response keys stay,
  so existing configs and scripts keep working.
- Old CLI names keep working as hidden aliases. Old API paths and view routes stay
  aliased for one release.
- Internal module names (`packages/proxy/src/upstreams/`, `apps/cli/src/upstream/`) can
  stay for now. Rename them only if a later cleanup touches those files anyway.
- "Upstream" may remain in code comments where it means the direction of traffic.
- Where "provider" already means something else, pick a distinct word: the model vendor
  on the Models page (`providerOf`) becomes **vendor**, and the mesh `provider` /
  `providerType` field is labeled **type** in the UI.

### D2 — Clean up leftovers along the way

Each fix or rename removes the dead code, stale comments, and outdated docs it touches.
The cleanup list below holds the ones already known.

### D3 — Release order

Fix every blocker and high entry in [`bugs.md`](./bugs.md) before the next `v*` tag. Do
the provider rename before [`provider-presets.md`](./provider-presets.md) so that phase
is built on the final names.

### D4 — Capture and retention defaults (2026-12-30)

Usage rollups stay on. Service logs stay on, with rotation and a retention preset.
Inspector traces, bodies, and media are off until the user enables them. Every store
gets a preset: `never`, `7d`, `30d`, `90d`, `6mo`, plus a clear-older-than action.
Work lives in [`storage.md`](./storage.md).

### D5 — Overview latency is time to first provider response (2026-12-30)

Usage `ms` is recorded when the provider response starts, not when a stream finishes.
That is the Overview / Usage "avg latency". Label it as time to first response.
Inspector keeps both numbers: TTFB at first byte, Total when the body ends.

---

## Provider rename (D1)

Runs as slice 2 of [`console.md`](../shipped/console.md).

### CLI

- [x] `ocproxy upstream` → `ocproxy provider` in `apps/cli/src/registry.ts`; keep
      `upstream` as a hidden alias group.
- [x] `policy upstream` → `policy provider`, with the old name hidden
      (`apps/cli/src/commands/policy.ts`).
- [x] `--upstreams` / `--upstream` → `--providers` / `--provider` on `token add|update`,
      `policy token`, and `nodes rotate`; accept the old flags.
- [x] Help summaries, examples, related links, and the "First start" line in
      `apps/cli/src/help.ts`; regenerate help snapshots.
- [x] Human output in `commands/upstream.ts`, `token.ts`, `policy.ts`, `models.ts`,
      `usage.ts`, `inspector.ts`, and `doctor.ts`.
- [x] Error messages in `upstream/control.ts`, `upstream/names.ts`, `control/token.ts`,
      `control/translation.ts`, `inspector/replay.ts`, and
      `packages/core/src/upstream-accessor.ts`.
- [x] Check `commands/completions.ts` lists `provider` and hides the alias.

### API and data plane

- [x] `/api/providers*` and `/api/policies/providers/:name`; map the old paths in
      `apps/cli/src/api/aliases.ts`.
- [x] Data-plane errors and hints in `packages/proxy/src/handler.ts`
      (`ocproxy provider enable …`, `<provider>:<model>`, `/<provider>/v1/*`).
- [x] Provider-related errors in `packages/proxy/src/guards.ts` and
      `translate/index.ts`.

### Dashboard

Parity and UI work is tracked in [`console.md`](../shipped/console.md).

- [x] Nav and mobile bar in `components/Shell.tsx`, `components/CommandPalette.tsx`,
      and the view in `App.tsx`: **Providers** at `#/providers`, with `#/upstreams`
      aliased.
- [x] `Upstreams.tsx` → `Providers.tsx`, `UpstreamEdit.tsx` → `ProviderEdit.tsx`,
      `UpstreamPicker.tsx` → `ProviderPicker.tsx`, `IconUpstreams` → `IconProviders`.
- [x] Policies tab and deep link `type=providers` (old `type=upstreams` still works),
      plus `components/PolicyChip.tsx`.
- [x] Labels, buttons, toasts, and empty states on Tokens, Models, Overview, Usage,
      Inspector, Nodes, Sessions, Failover, Context, Playground, and `FormatEditor`.
- [x] Web API methods in `apps/web/src/api/client.ts` and the mocks in `api/mock/`.
- [x] Audit event labels shown in the token history.

### Docs

- [x] `README.md`, `docs/*.md`, `docs/guides/*.md`, `apps/docs/index.md`, and
      `apps/docs/public/llms*.txt`.
- [x] `maintainer/systems/upstreams.md` and the open phase docs that describe user-facing
      names.
- [x] Add a check that fails when "upstream" reappears in dashboard copy or CLI help.

---

## Cleanup

- [x] Remove the `/api/clients` aliases, hidden `policy client`, `--client`, and the
      `#/clients`, `#/cloudflared`, `#/expose`, and `type=clients` view aliases after the
      next release. `/api/clients` is the name shipped in 0.4.0, so keep it for that one
      release.
- [x] Remaining "client" wording for tokens: `handler.ts` ("this client"), the Failover
      subtitle, and `client needs token or token_hash` in `packages/core/src/config.ts`.
- [x] Drop the token `protocol` field (`TOKEN_PROTOCOLS`, `--protocol`, the Tokens
      select). The proxy routes by URL path.
- [x] Drop `scopes` from the UI and CLI help; `proxy` is the only value.
      (Final: usage-read later added the documented `usage` read scope for `/v1/usage`;
      the UI exposes no scope controls and CLI help lists only `proxy`/`usage`.)
- [x] Remove `/api/expose` and `api/exposure.ts`; the POST is a no-op.
- [x] Remove the dead `/api/pair/mint` branch in `api/settings.ts` and the duplicate
      `/api/config` handler in `api/config.ts`.
- [x] Move the legacy `/api/policies` handler out of `api/index.ts` into its own module.
- [x] Replace the `withCfg` legacy shape in `api/upstreams.ts` with the flat
      `UpstreamInfo` fields in Upstreams, Tokens, Policies, and the mocks.
- [x] Remove the "older servers" fallbacks in `Policies.tsx`.
- [x] Remove unused web API methods: `getToken`, `getConfigKey`,
      `tailscaleLogin`, `getTokenContext`.
      (Final: `tailscaleLogin` and `getTokenContext` removed; `getToken` and
      `getConfigKey` are used by token deep links and the free-lane toggle.)
- [x] Remove test-only `planTranslation` and `errorBodyFor` in
      `packages/proxy/src/translate/`.
- [x] Remove `started` and `ctx` in the probe
      code, and the `google` prefix in `genericPath`.
- [x] Remove the `openrouter` branch in `models/rich.ts`; no such provider type exists.
- [x] Remove the duplicate CORS code and the `cors.allowed_origins` read in `handler.ts`.
- [x] Remove `readFailoverConfig` and the `data/failover.json` comments once BUG-036 is
      fixed; keep only the `loadConfig` migration.
- [x] Fix stale comments naming `*-control.ts`, `ui-api.ts`, and `node-rotate.ts` in
      `apps/cli/src/api/`.
- [x] Use one `control` helper in the API modules instead of the copies in
      `api/config.ts` and `api/hooks.ts`.
- [x] Merge the two probe loops in `control/translation.ts`.

---

## Small features and tweaks

### Providers and tokens

- [x] Add a default probe model field to the provider create and edit dialogs.
- [x] Offer to probe right after creating a provider.
- [x] Show on the Providers list when a provider has no usable format.
- [x] Show each token's usable formats on the Tokens page (after BUG-042).
- [x] Use the provider picker for the node-token allowlist on Nodes and Sessions instead
      of a free-text field defaulting to `opencode-free`.
- [x] Replace `--requires-session` with a `session_mode` of `auto | static | off` when
      [`session-affinity.md`](./session-affinity.md) lands.
- [x] Decide whether OpenCode Console gets derived session IDs by default.
      (Decision: yes, Console derives by default like Go as a cache optimization;
      `session_mode: off` opts out.)

### Dashboard

Parity and UI work is tracked in [`console.md`](../shipped/console.md).

- [x] Cache the CSRF token instead of fetching `/api/session` before every write.
- [x] Fix the "Service proxy stoped successfully" toast on Overview.
- [x] Add the first `apps/web` tests for the API client and routing.
- [x] Failover page (`apps/web/src/pages/Failover.tsx`): say failover covers
      429, 5xx, timeouts, and network errors — not a `200` whose stream ends
      before its terminal event (BUG-057). Show the clear options there:
      detect and signal truncated streams, retry empty `200`s before the first
      byte, optional buffered strict retry. Do not imply every dead request
      fails over.
- [x] Toast stack cap at 3 with collapse, and above the bottom bar on small screens
      (see [`console-layout.md`](./console-layout.md) deferred list).
- [x] Free-lane harness toggle (`free_lane.harness_prompt`, default on) with the
      OpenCode free-lane badge on the global tools mode (2026-12-31).
- [x] Tools mode default is `client` (schema default changed from `merge`).

### Translation

- [x] Decode Anthropic requests straight into the IR instead of going through
      `anthropicToOpenai` (`packages/proxy/src/translate/ir.ts`).
- [x] Map the remaining lossy chat fields listed under "Out of scope" in
      the shipped receipt [`../shipped/non-chat-passthrough.md`](../shipped/non-chat-passthrough.md).
- [x] Assert the outbound URL, auth, and body in the translation integration tests, and
      use each format's real adapter type there.

---

## Docs to refresh

User-facing docs are covered by [`../shipped/polish.md`](../shipped/polish.md).

- [x] Update old module paths in `tailscale.md` (phase closed; receipt in
      [`../shipped/tailnet-bind.md`](../shipped/tailnet-bind.md)).
- [x] `maintainer/phases/README.md`: drop the duplicate "Proposed" list and point the
      architecture-review rows at the phase docs that now cover them.
