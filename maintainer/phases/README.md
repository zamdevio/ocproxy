# Phases

Open work only. Shipped receipts live in [`../shipped/README.md`](../shipped/README.md). Durable maps under [`../systems/`](../systems/).

## Open

Core slices of the 2026-12-28 batch shipped; receipts
[`exposure-lifecycle`](../shipped/exposure-lifecycle.md) and
[`free-lane-gate`](../shipped/free-lane-gate.md). What remains:

1. [`free-lane-gate.md`](./free-lane-gate.md) — opt-in cross-type fallback for gate
   rejections. Blocked on the model-mapping decision (open question 1).
2. [`tunnel.md`](./tunnel.md) — restore the previous tunnel when a mode switch fails,
   supervise cloudflared with the service, `doctor check` tunnel checklist.
3. [`tailscale.md`](./tailscale.md) — follow-ups listed under Open work.
4. [`dashboard-sessions.md`](./dashboard-sessions.md) — `tunnel use` revoke (housekeeping);
   shorter remote defaults stay opt-in unless decided otherwise.
5. [`backup.md`](./backup.md) — first-class zip backup/restore (CLI + web). The session row
   shape is now settled (`surface`, `host`), so `sessions.json` can be included.

Provider-first mesh design lives under [`../systems/provider-mesh.md`](../systems/provider-mesh.md); receipt [`../shipped/provider-mesh.md`](../shipped/provider-mesh.md).

Commit/push only when asked.
