# Gateway router

Historical receipt for the first gateway process; current product map is
[`../systems/nodes.md`](../systems/nodes.md) and
[`nodes-gateway-merge.md`](./nodes-gateway-merge.md).

- `packages/proxy/src/node-router.ts`: sticky selection, least-used first,
  soft caps, cooldown with backoff, fallback when everything is cooling.
- `packages/proxy/src/gateway.ts`: authenticates client tokens, forwards to a
  node with its token, retries another node on 429/error, persists daily usage.
- Originally `ocproxy gateway start|status|stop` as a supervised service on
  port **7412**. That daemon is gone; the pool is in-process at `/gateway` on
  the main service with `gateway on|off`.
- Unit tests for selection; live check: sticky to n1, then failover to n2 when
  n1 is killed.
