# Dashboard config — slice 4: policies and context (2026-12-28)

Phase: [`../phases/dashboard-config.md`](../phases/dashboard-config.md). Rules and
context go through shared control modules; `ui-api.ts` shrinks again.

- **Rules control.** `apps/cli/src/rules-control.ts`: add, update (including an id
  rename), move, remove, and list over `config.rules`. Globs (`*`, blank, `null`) mean
  any; limit rules require `rpm` and/or `max_output_tokens`, and non-limit rules drop
  `limit`. Every write is audited (`rule.created|updated|moved|removed`).
- **CLI.** `policy rule add|set|move|rm` (with `remove` as an alias), `--rpm none` /
  `--max-output none` clear a limit, `--to N` moves a rule. `context show|set|reset
  --token NAME` edits one token's override; a field set to `inherit` drops just that
  field, and `reset --token` drops the whole override.
- **Context control.** `context-control.ts` gained `TokenContextView`, `get/set/reset`
  token overrides, and `listTokenContexts`. Global `context.updated` / `context.reset`
  and per-token `context.updated` / `context.reset` are audited. `node_link` clients are
  not valid token targets.
- **API.** `commands/rules-api.ts` owns `/api/rules`, `/api/rules/:id`,
  `/api/rules/:id/move`, plus the older `POST /api/policies` and `DELETE
  /api/policies/:id`; `commands/context-api.ts` owns `/api/context` and
  `?token=NAME`. `ui-api.ts` dropped its inline rule and context blocks (1255 → 1189
  lines) and delegates both prefixes.
- **Dashboard.** Rules extracted from `Policies.tsx` into `PolicyRules.tsx`: add/edit
  dialog with free-text token/model globs (runtime supports globs, and `EntityPicker`
  blocked them), one Reorder button opening a single order dialog instead of per-row
  up/down buttons, and remove. Context gains "use upstream window" (a checkbox on Max
  Tokens) and `ContextOverrides.tsx` for per-token settings. Mocks in `api.ts` cover
  every new control.
- **Base URL reuse.** Removed `findDuplicate` from `packages/core/src/upstream-accessor.ts`:
  different upstreams may now share a base URL (e.g. two providers on one gateway with
  different credentials or headers), while name and built-in checks stay. Added a
  regression test in `upstream-accessor.test.ts`.
- **Tests.** `rules-control.test.ts` covers rules control, API, legacy paths, audit,
  per-token context inheritance/reset, and 404s. `context-control.test.ts` updated for
  the actor argument. Help snapshots regenerated for the new leaves and flags.
