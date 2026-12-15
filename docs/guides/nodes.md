# Nodes and mesh

A **node** is another machine’s ocproxy service that the primary can use as a
**backend** for models. Capability is whatever that node’s stored bearer token
allows (upstreams and models), not a hard-coded free-only lane.

## Primary vs worker

| Role | Runs | Owns |
|------|------|------|
| **Primary** | `service` | `nodes.json`, merged catalog, `/v1` mesh pick |
| **Worker** | `service` only | Its own proxy on **7410**; enrollment tokens for primaries |

Register a worker on the primary by URL to that worker’s **7410**. Prefer a
**dedicated enrollment** credential (show-once + QR), not a shared daily proxy
token:

```bash
# On the worker: mint enrollment + QR (default upstreams: opencode-free)
ocproxy nodes link worker --url https://worker.example.com:7410 --upstreams opencode-free

# On the primary: enroll from that JSON (or dashboard Nodes → Scan / paste)
ocproxy nodes enroll '<enrollment-json>'
```

Dashboard: on the **worker**, **Sessions → Nodes** lists every enrollment token
minted for primaries (allowlist, last used, rotate/revoke) and can mint
show-once. On the **primary**, **Nodes → Scan / paste** enrolls or refreshes.
The primary never sees the worker’s enrollment list — only the single secret
it scanned into `nodes.json`.

Free-only is a mint-time choice (`--upstreams opencode-free`). Omit or widen
upstreams when the node should use more providers.

## Reachability

A node URL is anything that hits the worker’s proxy on **7410**:

- Tailscale: `http://WORKER_HOST:7410` or a MagicDNS / serve HTTPS URL
- Cloudflare: quick or named tunnel aimed at that worker’s **7410**
- Other private or public hosts that can reach the worker service

cloudflared and Tailscale are ingress to **7410**. They are not a third
ocproxy listen port. The primary only needs the URL reachable and `/health` OK.

```bash
ocproxy nodes probe
ocproxy nodes wake worker
```

After a successful probe the node record stores a compact **host fingerprint**
(`os`, `arch`, `hostname`, `user`) from the worker’s `GET /api/node-info`, and
refreshes the mesh model cache under the stored token.

## One port

| Surface | Location |
|---------|----------|
| Proxy + dashboard + mesh | **7410** (`/v1`, `/api`, SPA) |

```bash
ocproxy service start
```

Clients use a token with `proxy` scope against this machine’s `/v1`. The primary
picks local or node backends for the requested model.

## CLI vs web edits

API, CLI, and dashboard share one model. Field changes and ops
(enable/disable, probe, wake, rotate counters, enroll) exist in all three.

```bash
ocproxy nodes set worker --url https://worker.example.com:7410 --token TOKEN --label vps --cap 150
ocproxy nodes probe worker
ocproxy nodes enable worker
```

`remove` / `rm` still deletes a node; use `set` to change fields in place.

## Host fingerprint

Compact fields on the node list after probe: `os`, `arch`, `hostname`, and
`user` (not a full `uname -a`).
