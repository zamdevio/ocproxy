# Phases

Open work only. Shipped receipts live in [`../shipped/README.md`](../shipped/README.md). Durable maps under [`../systems/`](../systems/).

## Open

### Priority 1 — fix what users hit today

1. [`tunnel.md`](./tunnel.md) — tunnel robustness & lifecycle. **First:** `pair --tunnel` must use the configured named tunnel instead of tearing it down for a quick one. Partial fixes sit uncommitted in the working tree (help snapshots need refreshing).
2. [`free-lane-gate.md`](./free-lane-gate.md) — classify `FreeUsageLimitError` 429s as gate rejections (merged client tool roster, measured), stop them cooling egress/nodes, opt-in cross-type fallback, inspector visibility.
3. [`tailscale.md`](./tailscale.md) — `tailscale off` removes ocproxy's serve handler and the tailnet connection; bind returns to `config.host`; scoped serve removal.

### Priority 2 — security posture

4. [`dashboard-sessions.md`](./dashboard-sessions.md) — sessions record their surface, shorter remote lifetime, opt-in revoke on exposure change. Verified **not** an auth bypass; stable named hostnames just keep cookies valid.

### Priority 3 — later

5. [`backup.md`](./backup.md) — first-class zip backup/restore (CLI + web later). Thin `config export` stays redacted-only.

## Dependencies

- `tunnel.md` (pairing item) and `tailscale.md` are independent and can run in parallel; both should share one "ensure exposure" helper style in `services.ts`.
- `dashboard-sessions.md` hooks into `tunnel stop` / `tailscale off`. Land it after those commands settle (tunnel + tailscale phases).
- `free-lane-gate.md` is independent of the exposure work. Its cross-type fallback item needs a model-mapping decision first (open question in the doc).
- `backup.md` should include `sessions.json` only after `dashboard-sessions.md` fixes the session row shape.

Provider-first mesh design lives under [`../systems/provider-mesh.md`](../systems/provider-mesh.md); receipt [`../shipped/provider-mesh.md`](../shipped/provider-mesh.md).

Commit/push only when asked.
