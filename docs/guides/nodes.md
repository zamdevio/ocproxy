# Nodes and gateway

A **node** is another machine’s ocproxy service that the primary can forward
pool traffic to. The **gateway** is policy over that inventory: sticky /
least-used routing, cooldown, and failover. Capability is whatever that
node’s bearer token allows (upstreams and scopes), not a hard-coded free-only
lane.

## Primary vs worker

| Role | Runs | Owns |
|------|------|------|
| **Primary** | `service` (pool at `/gateway` when attached) | `nodes.json` |
| **Worker** | `service` only | Its own proxy on **7410** |

Register a worker on the primary by URL to that worker’s **7410**:

```bash
# On the worker: mint a token the pool will present
ocproxy token add pool-node --scopes proxy --upstreams opencode-free

# On the primary: point at the worker’s reachable 7410
ocproxy nodes add azvps https://azvps.example.ts.net --token SECRET --label vps
```

Free-only is a mint-time choice (`--upstreams opencode-free`), not a gateway
rule. Omit or widen upstreams when the node should use more providers.

## Reachability

A node URL is anything that hits the worker’s proxy on **7410**:

- Tailscale: `http://100.x.x.x:7410` or a MagicDNS / serve HTTPS URL
- Cloudflare: quick or named tunnel aimed at that worker’s **7410**
- Other private or public hosts that can reach the worker service

cloudflared and Tailscale are ingress to **7410**. They are not a third
ocproxy listen port. The gateway only needs the URL reachable from the
primary and `/health` OK.

```bash
ocproxy nodes probe
ocproxy nodes wake azvps
```

After a successful probe the node record stores a compact **host fingerprint**
(`os`, `arch`, `hostname`, `user`) from the worker’s `GET /api/node-info`.

## One port, pool attach

| Surface | Location |
|---------|----------|
| Proxy + dashboard | **7410** |
| Node pool | Same service at **`/gateway`** on **7410** |

There is no separate gateway daemon. Pair, Tailscale, and Cloudflare on the
primary front **7410**, so dashboard, `/v1`, and `/gateway` share one exposure
path.

```bash
ocproxy service start
ocproxy gateway on          # attach pool (default; config gateway.enabled)
ocproxy gateway status      # enabled + http://127.0.0.1:7410/gateway + node counts
ocproxy gateway off         # detach: /gateway* → 404; service keeps running
```

`gateway up` / `down` are aliases of `on` / `off`. Legacy `start` / `stop` /
`restart` map to on/off and never spawn port **7412**. Autostart is
`service enable` only.

Clients that should use the pool need a token with `gateway` scope. A token
with only `proxy` scope hits that machine’s own `/v1`.

## CLI vs web edits

API, CLI, and dashboard share one model. Field changes and ops
(enable/disable, probe, wake, rotate) exist in all three.

```bash
ocproxy nodes set azvps --url https://new-host:7410 --token SECRET --label vps --cap 150
ocproxy nodes probe azvps
ocproxy nodes enable azvps
```

`remove` / `rm` still deletes a node; use `set` to change fields in place.

## Host fingerprint

Compact fields on the node list after probe: `os`, `arch`, `hostname`, and
`user` (not a full `uname -a`). Optional `parent` / `via` provenance may
follow for nested imports.
