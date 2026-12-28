# Free-lane gate labelling (2026-12-28)

Phase: [`../phases/free-lane-gate.md`](../phases/free-lane-gate.md) (cross-type fallback
still open). Durable map: [`../systems/impersonation.md`](../systems/impersonation.md).

- **Finding.** The `429 FreeUsageLimitError` some clients got on `big-pickle` was the
  gate scoring the merged tool roster (15+ Cursor tool names → 429, 12 → 200), not quota
  and not size. The OpenCode CLI and playground pass because they send no foreign tools.
- **Classification.** `free-lane/gate.ts`: that 429 with client tools merged is
  `free-gate-tools`. Without client tools the old meaning stands (may be per-IP quota).
- **No collateral.** Gate rejections stop the egress walk and same-type failover, set no
  egress or node cooldown; mesh hops honor the node's `x-ocproxy-reason`.
- **Visible.** Response header `x-ocproxy-reason: free-gate-tools` (CORS-exposed), body
  unchanged; audit warn with tool counts; usage `reason` + `rejected`; inspector badge,
  filter, and hint.
- **Per-client `tools_mode`.** `policy client set NAME --tools-mode
  merge|template|client|default` and the Policies page select.
- **Not doing:** renaming or laundering tool rosters to get past the classifier.
- **Verified live:** plain request 200; 18 Cursor tools in merge → 429 labelled with a
  usage row; same request with the client on `template` → 200.

Tests: `integration.test.ts` (labelled with no failover walk; no client tools still
walks; template mode drops the client tool).
