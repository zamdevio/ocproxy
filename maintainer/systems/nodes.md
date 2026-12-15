# Nodes and gateway

Durable map. Open execution: [`../phases/nodes-gateway.md`](../phases/nodes-gateway.md).

## Roles

- **Primary:** runs `service`; owns `nodes.json`; local data plane + (after merge) pool at `/gateway`.
- **Worker:** runs `service` only; registered on the primary by URL to its **7410**.

## Reachability

Worker URL = anything that hits that proxy: Tailscale IP, Cloudflare tunnel to 7410, or other host. Cloudflared is ingress, not a third ocproxy listen port.

## Capability

Pool forwards with the node’s bearer token. Remote proxy enforces that token’s upstreams/scopes. Free-only is a mint-time policy, not a gateway hard-code.

## Ports

| Today | After Phase 5 |
|-------|----------------|
| Proxy/dashboard **7410** | Same |
| Gateway process **7412** | Deprecated; pool at **`/gateway`** on 7410 |

## Mutation UX

- **Web:** edit/change.
- **CLI:** `nodes remove` / `rm` then `nodes add` for field changes; declare flags on `add`.

## Fingerprint

Compact fields on probe: `os`, `arch`, `hostname`, `user` (+ optional `parent`/`via`).
