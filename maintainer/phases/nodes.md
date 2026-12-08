# Phase: nodes

Quota pooling across machines. Node registry in `data/nodes.json`, router in
`packages/proxy`.

## Registry

Each node: `name`, `url`, `token`, `label`, `enabled`, `soft_cap`, `used_today`,
`cooldown_until`, `last_probe`, `last_error`.

```
ocproxy nodes list
ocproxy nodes add NAME URL [--token T] [--label L] [--cap N]
ocproxy nodes rm NAME
ocproxy nodes enable|disable NAME
ocproxy nodes probe [NAME] [--all]
ocproxy nodes wake NAME
ocproxy nodes status [--json]
ocproxy nodes rotate NAME
```

- `probe`: checks reachability and quota (`200` ready, `429` cooling/spent),
  records the result and refreshes the merged catalog.
- `wake`: probe, then a minimal warm-up request so the next real call is fast.
- `status`: ready / cooling / capped / busy with counters, shared by the CLI
  and the dashboard.

## Router

- Sticky: a conversation stays on one node.
- `429` cools the node (honour `retry-after`, default 60 s) and fails over.
- Prefer the least-used ready node.
- Soft cap per node (default 150/day); when all are capped, keep serving via
  the least-used node instead of failing.
- `GET /v1/models` merges the nodes' catalogs.
- User-controlled knobs in config: cooldowns, soft caps, retry count, sticky
  TTL, per-node weight.
