# Phases

Open work only. Shipped receipts live in [`../shipped/README.md`](../shipped/README.md). Durable maps under [`../systems/`](../systems/).

## Open

Core slices of the 2026-12-28 batch shipped; receipts
[`exposure-lifecycle`](../shipped/exposure-lifecycle.md) and
[`free-lane-gate`](../shipped/free-lane-gate.md). What remains:

1. [`free-lane-gate.md`](./free-lane-gate.md) — cross-type fallback: decided not to
   build (2026-12-28); the label and per-client `tools_mode` are the answer.
2. [`tunnel.md`](./tunnel.md) — DNS route dry-run, zone validation (both need the
   Cloudflare API).
3. [`tailscale.md`](./tailscale.md) — follow-ups listed under Open work.
4. [`dashboard-sessions.md`](./dashboard-sessions.md) — `tunnel use` revoke (housekeeping);
   shorter remote defaults stay opt-in unless decided otherwise.
5. [`backup.md`](./backup.md) — first-class zip backup/restore (CLI + web). The session row
   shape is now settled (`surface`, `host`), so `sessions.json` can be included.

Provider-first mesh design lives under [`../systems/provider-mesh.md`](../systems/provider-mesh.md); receipt [`../shipped/provider-mesh.md`](../shipped/provider-mesh.md).

Commit/push only when asked.
