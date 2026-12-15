# Nodes and mesh

Durable map for registered workers as backends behind the primary `/v1` catalog.

## Roles

- **Primary:** runs `service`; owns `nodes.json`; merged catalog + mesh hop on `/v1`.
- **Worker:** runs `service` only; registered on the primary by URL to its **7410**.

## Mental model

- **Nodes** = inventory + evolving state (ready / probing / cooling / quota-capped / unreachable / disabled).
- **Mesh** = provider-first pick of local or node backends for `(providerType, modelId)` — health, cooldown, quota, failover.
- **Local-first:** one machine remains first-class; workers enhance capacity.
- **One port:** `/v1`, `/api`, SPA on the same service.

## Reachability

Worker URL = anything that hits that proxy: Tailscale IP, Cloudflare tunnel to 7410, or other host. Cloudflared is ingress, not a third ocproxy listen port.

## Capability

Primary hops with the node’s bearer token. Remote proxy enforces that token’s upstreams/models. Free-only is a mint-time policy.

**Enrollment credentials:** worker mints a dedicated node-session client via `nodes rotate` / Sessions → Nodes (show-once + QR). Primary stores it with `nodes enroll` or Nodes → Scan / paste. Soft-cap usage resets use `nodes reset`, not rotate. See [`provider-mesh.md`](./provider-mesh.md).

## Ports

| Surface | Location |
|---------|----------|
| Proxy / dashboard / mesh | **7410** |

## Surfaces (same model)

Field mutation and ops (add / rm / set / enable / disable / probe / wake / reset / rotate / enroll / status with **reasons**) live in **API + CLI + dashboard**. No surface-owned business logic.

## Fingerprint

Compact fields on probe: `os`, `arch`, `hostname`, `user`.

## Failure visibility

Never only “offline”. Surfaces should carry why: unreachable, cooling, quota, 429/5xx, disabled, recovering.
