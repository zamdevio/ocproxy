# Phase 5 — Merge gateway into service (`/gateway` on 7410)

**Depends on:** Phases 1–2 docs/API awareness; ideally after 1–4 so users aren’t mid-7412.  
**Locked brief:** [`nodes-gateway.md`](./nodes-gateway.md).

## Goal

One listen port. Pool is a path on the main service. Pair / Tailscale / CF cover dashboard, `/v1`, and the pool. Host fingerprint on node list. Deprecate 7412 daemon.

**Steer by** architectural principles in [`nodes-gateway.md`](./nodes-gateway.md): gateway = policy over node **state**; expose **why** unavailable; route ownership (`/gateway/*`) not a second process; local-first; sessions remain the control plane; API/CLI/web share one model.

## Architecture

```
client → primary service :7410
  /          dashboard
  /v1        local proxy (proxy-scoped token)
  /gateway   node pool (gateway-scoped token) → worker :7410 URLs
```

Workers keep running **only** `service` on 7410. Primary registers them via Tailscale or CF URL.

## Work

### Mount pool on main server

- Wire [`packages/proxy/src/gateway.ts`](../../packages/proxy/src/gateway.ts) (or equivalent) under locked prefix **`/gateway`** on the main proxy fetch handler.
- Auth: bearer client token with `gateway` scope (same rules as today).
- Keep sticky / least-used / cooldown behavior.
- Document exact path layout in [`docs/endpoints.md`](../../docs/endpoints.md) and [`docs/guides/nodes.md`](../../docs/guides/nodes.md).

### Host fingerprint

- Worker exposes compact info: `GET /api/node-info` (or agreed `/health` extension): `os`, `arch`, `hostname`, `user`.
- Primary `nodes probe` stores fingerprint on the node record; CLI table + web Nodes show it.
- Optional later in this phase: import a worker’s child nodes with `parent` / `via` metadata (flat list on primary).

### Deprecate 7412 process — attach/detach, not start/stop

- Control model (locked mid-phase): **`gateway on|off`** with **`up|down`** aliases (same pattern as `tailscale on|off`). Persist `gateway.enabled` (default true).
- When **off**: unified handler returns **404** for `/gateway*`; nodes registry/API still work. Does not stop the service.
- `start`/`stop`/`restart` deprecate → on/off; never spawn 7412. Clear any leftover 7412 daemon.
- Dashboard gateway panel: on/off + `http://{host}:{port}/gateway` + node counts/reasons.

### Expose story

- Pair / tunnel / Tailscale unchanged: they already front 7410; pool is included automatically after mount.

## Done when

- One `ocproxy service start`; clients can use the documented `/gateway` paths on 7410.
- Node list shows os/arch/hostname/user after probe.
- 7412 daemon gone or alias-only; docs match.
- CF/Tailscale to primary reaches the pool without a second tunnel.
