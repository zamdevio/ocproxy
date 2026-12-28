# Dashboard config — slice 5: nodes and egress (2026-12-28)

Phase: [`../phases/dashboard-config.md`](../phases/dashboard-config.md). Nodes and egress
go through shared control modules; `ui-api.ts` shrinks again.

- **Nodes control.** `apps/cli/src/nodes-control.ts`: `readNodes` / `writeNodes`,
  `publicNode`, `nodeCounts`, `addNode`, `enrollNode`, `updateNode`, `removeNode`,
  `setNodeEnabled`, `resetNodes`, `probeNodeHealth`, `probeAllNodes`,
  `fingerprintHost`. One add/enroll/set behaviour: name-clash rule, `host_id`
  dedupe, token list (prefix only in public views), audit on every mutation.
- **Egress control.** `apps/cli/src/egress-control.ts`: `listEgress`, `addEgress`,
  `removeEgress`, `replaceEgress`, `resetEgress`, `probeEgress`. Empty allowlist
  stays stored as `"direct"` and is returned as `[]`; one probe path for CLI and
  API.
- **CLI.** `commands/nodes.ts` and `commands/egress.ts` are thin wrappers calling
  control functions via `controlOrFail`. `egress set --from URL --to URL` replaces
  one allowlist target (parity with the dashboard's egress edit); help snapshots
  regenerated.
- **API.** `commands/nodes-api.ts` owns `/api/nodes*` (including enroll, bulk
  probe/wake/reset, per-node enable/disable/probe/wake/reset, PATCH, DELETE);
  `commands/egress-api.ts` owns `/api/egress*`. `ui-api.ts` (1255 → ~870 lines)
  delegates both prefixes and keeps `nodeCounts` for `/api/status`.
- **Dashboard.** `Nodes.tsx` replaces per-row Reset buttons with one header
  **Reset** button opening a chooser ("All nodes" or one node), following the
  page-level choice rule. `apps/web/src/api.ts` mocks `POST /api/nodes/enroll`.
- **Tests.** `nodes-control.test.ts` and `egress-control.test.ts` cover add,
  enroll/host_id merge, token hiding, update/enable/reset/remove, allowlist
  semantics and replacement, API delegation, and 400/404 mapping.
