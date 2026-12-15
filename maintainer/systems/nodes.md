# Nodes and gateway

Durable map. Open execution: [`../phases/nodes-gateway.md`](../phases/nodes-gateway.md).

## Roles

- **Primary:** runs `service`; owns `nodes.json`; local data plane + (after merge) pool at `/gateway`.
- **Worker:** runs `service` only; registered on the primary by URL to its **7410**.

## Mental model

- **Nodes** = inventory + evolving state (ready / probing / cooling / quota-capped / unreachable / disabled).
- **Gateway** = policy that routes on that state (health, cooldown, quota, failover, LB) — not a second product.
- **Local-first:** one machine remains first-class; workers enhance capacity.
- **One port after merge:** `/v1`, `/api`, `/gateway` on the same service. Temporary 7412 tears out in Phase 5.

## Reachability

Worker URL = anything that hits that proxy: Tailscale IP, Cloudflare tunnel to 7410, or other host. Cloudflared is ingress, not a third ocproxy listen port.

## Capability

Pool forwards with the node’s bearer token. Remote proxy enforces that token’s upstreams/scopes. Free-only is a mint-time policy, not a gateway hard-code.

## Ports

| Surface | Location |
|---------|----------|
| Proxy/dashboard | **7410** |
| Node pool | **`/gateway`** on 7410 (attach via `gateway on` / `gateway.enabled`) |

Legacy **7412** daemon is removed; `gateway start|stop` alias on/off only.

## Surfaces (same model)

Field mutation and ops (add / rm / set / enable / disable / probe / wake / rotate / status with **reasons**) live in **API + CLI + dashboard**. No surface-owned business logic.

## Fingerprint

Compact fields on probe: `os`, `arch`, `hostname`, `user` (+ optional `parent`/`via`).

## Failure visibility

Never only “offline”. Surfaces should carry why: unreachable, cooling, quota, 429/5xx, disabled, recovering.
