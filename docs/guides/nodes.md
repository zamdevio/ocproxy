# Nodes and mesh

A **node** is another machine’s ocproxy service that the **primary** can use as
a **backend** for a model. The primary owns a merged catalog and picks a
backend on **`/v1`**. Capability is whatever the worker’s stored enrollment
token allows (providers and models)—not a hard-coded free-only lane.

## Primary vs worker

| Role | Runs | Owns |
|------|------|------|
| **Primary** | `service` | `nodes.json`, merged catalog, `/v1` mesh pick |
| **Worker** | `service` only | Proxy on **7410**; enrollment tokens minted for primaries |

Register a worker on the primary by URL to that worker’s **7410**. Prefer a
**dedicated enrollment** credential (show-once + QR), not a shared daily proxy
token.

## Enrollment commands

Node tokens are **session tokens** on the worker: each mint is a new credential
with its own allowlist, issued-at, and expiry (default **30 days**; `--expires never`
for long-lived service credentials). Multiple tokens coexist until revoked.

| Where | Command | What it does |
|-------|---------|----------------|
| **Worker** | `ocproxy nodes rotate [FROM]` | Mint a **new** node-session token (optional `FROM` copies allowlist). Prints plaintext **once** + QR. Does **not** replace or revoke older tokens. Does **not** change soft caps. |
| **Primary** | `ocproxy nodes enroll '<json>'` | Add that token under one node entry in `nodes.json` (same as Nodes → Enroll). Same `host_id` merges into the existing node (“already exists as X”); does not create a duplicate. |

```bash
# Worker: mint new session token + QR (default expiry 30d; providers: opencode-free)
ocproxy nodes rotate --url https://worker.example.com:7410 --providers opencode-free
ocproxy nodes rotate --expires never --providers opencode-free

# Primary: enroll (same host_id appends another token to the same node)
ocproxy nodes enroll '<enrollment-json>'
```

Revoke a specific worker token via Sessions → Nodes or by deleting that
node-session client. Soft-cap counters are separate (`nodes reset`).

### Soft cap vs rotate

| Concern | Command / UI |
|---------|----------------|
| Soft daily **cap** (policy) | `nodes set --cap` / Policies / Nodes edit |
| Clear **today’s usage** + cooldown | `nodes reset [NAME]` / Nodes → **Reset** |
| Node-session lifecycle | `nodes rotate` / Sessions → Node tokens · Mint new · Edit allowlist · Revoke |

Soft cap is a policy knob. Credential mint never clears `usedToday`.

## Dashboard map

| Role | Page | Purpose |
|------|------|---------|
| **Worker** | **Sessions → Node tokens** | List every node-session token: provider/model allowlist, last used, expiry, mint new / edit allowlist / revoke |
| **Primary** | **Nodes → Enroll / Add Node** | Enroll a token under one node (`host_id` dedupe; multiple tokens per node); Add Node can test connectivity and preview the node's providers/models before saving |
| **Either** | **Nodes** inventory | Probe/wake, enable/disable, soft caps, Reset usage; edit dialog shows supported providers/models from the node's `/v1/models` |
| **Primary** | **Models** | Merged catalog with `via local:…` / `via node:…` |

The primary never sees the worker’s full token list—only the secrets it enrolled
into `nodes.json` (possibly several per host).

Free-only is a mint-time choice (`--providers opencode-free`). Omit or widen
providers when the node should use more of them. The dashboard mint/edit dialogs
also pick allowed models from the selected providers and let you edit a minted
token's provider/model allowlist or expiry without rotating its secret.

## Routing on `/v1`

1. Client calls the **primary** with a normal `proxy`-scoped token.
2. Primary merges catalogs by `(providerType, modelId)` (TTL ~10 minutes;
   probe on add/wake; manual refresh on Models/Nodes).
3. Trust = advertised models ∩ token allowlist on the worker.
4. Primary tries local providers, then node backends; instance cooldown on
   **429/5xx**; whole-node cooldown on **unreachable / auth**.
5. Hop presents the **stored** node token to the worker’s `/v1`; the worker
   enforces its own client policy.

Playground uses the same path; optional debug pin is documented in
[Playground and auto mesh](./playground.md).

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

After a successful probe the node record stores the stable **`host_id`** from
the worker’s `GET /api/node-info`. Hostname and user are included only when the
probe sends an enrolled node-session token. The same probe refreshes the mesh
model cache under that token.

## One port

| Surface | Location |
|---------|----------|
| Proxy + dashboard + mesh | **7410** (`/v1`, `/api`, SPA) |

```bash
ocproxy service start
```

## CLI reference (nodes)

Matches `ocproxy nodes` / `ocproxy help nodes`:

| Subcommand | Role |
|------------|------|
| `list` / `status` | Inventory and ready/cooling/capped state |
| `add` | Add by URL + token (manual); prefer `enroll` when you have QR/JSON |
| `enroll` | Primary: from enrollment JSON (same `host_id` merges tokens) |
| `rotate` | Worker: mint new node-session token (show-once + QR; `--expires`) |
| `reset` | Clear soft-cap **usage** + cooldown |
| `set` | Change url / token / label / `--cap` |
| `rm` / `remove` | Delete a node |
| `enable` / `disable` | Toggle |
| `probe` / `wake` | Reachability + warm; refreshes mesh model cache |
| `capabilities` | Show a node's supported providers and models (`--refresh` refreshes the cache) |

```bash
ocproxy nodes set worker --url https://worker.example.com:7410 --token TOKEN --label vps --cap 150
ocproxy nodes probe worker
ocproxy nodes enable worker
ocproxy nodes reset worker
```

API, CLI, and dashboard share one model.

## Host fingerprint

Compact fields on the node list after probe: `os`, `arch`, `hostname`, and
`user` (not a full `uname -a`).
