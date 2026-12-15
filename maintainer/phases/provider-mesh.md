# Provider-first mesh (design)

**Status:** design locked. Implementation not started.  
**Cursor plan:** `provider_mesh_design_7f6847aa`  
**Extends:** nodes inventory + softCap/probe/wake from phases 1–5. **Removes** the `/gateway` pool route.

## Goal

Treat registered workers as **backends behind models**, not as a separate client product. Primary owns a merged catalog, picks a backend per request, fails over with cooldown. Workers enforce allowlists via dedicated **node-link** client tokens.

## Locked architecture

### Routing locus — provider-first (A)

- Primary **`/v1`** is the only client data-plane entry for mesh.
- Catalog key: `(providerType, modelId) → [backends…]`.
- Backend instances: `local:<upstreamName>` or `node:<nodeName>/<upstreamName>`.
- Client tokens stay dumb. Primary picks backend, cools instances, fails over to another backend that still has the same model.
- Nodes are capacity/quota behind the catalog, not a second API surface.

### `/gateway` — removed

The raw node-pool path is **redundant** once nodes are backends under `/v1`.

- **Remove** `/gateway` (and attach/detach as a client-facing pool).
- Do **not** keep a compatibility pool “until mesh is proven.”
- `gateway on|off|status` as pool attach goes away with the path (CLI/docs cleanup in implementation).
- Historical receipts (`shipped/gateway.md`, `shipped/nodes-gateway-merge.md`) stay as history; durable map in `systems/nodes.md` updates when this phase ships.

### Worker allowlists — dedicated link token (A)

- On the **worker**: mint a normal client token with narrow upstreams/models/rpm.
- Primary stores that token on the node record (`nodes add` / Scan / QR).
- Worker enforces policy via existing client policy — no parallel “node accept” config.
- **Reject** one global gateway secret shared by all control planes.

### Node-as-provider flow

1. Primary owns the merged catalog.
2. Primary **probes** the worker (e.g. models listing) under the stored **link token**.
3. Primary merges results into the catalog (trust ∩ allowlist — see below).
4. On `/v1` chat (etc.): primary picks a backend for `(providerType, modelId)`, applies cooldown/failover.
5. Hop to worker: primary presents the link token to worker **`/v1`**; worker runs its own client policy, then upstream.

```mermaid
flowchart TB
  app[App_or_Playground]
  primaryClient[PrimaryClientToken_proxy]
  primary[Primary_7410]
  catalog[MergedCatalog]
  local[LocalUpstream]
  nodeTok[StoredNodeLinkToken]
  worker[Worker_7410_v1]
  workerPolicy[WorkerClientPolicy]

  app -->|Bearer primaryClient| primary
  primary --> catalog
  catalog --> local
  catalog -->|Bearer nodeTok| worker
  worker --> workerPolicy
```

## Two-token model

Scopes are **path gates on the receiving machine**, not “this token may travel to another control plane.”

| Token | Minted on | Used by | Scope needed |
|-------|-----------|---------|--------------|
| Primary client | Primary | Apps, playground, Models UI → primary `/v1` | `proxy` on primary |
| Node-link | Worker | Primary → worker `/v1` (server-side only) | `proxy` on worker + narrow allowlist |

- **Dual-scope** (`proxy,gateway`) remains allowed on a token for enum compatibility; after `/gateway` removal, **`gateway` unlocks no path** until a later cleanup redefines or drops it. First mesh slice does **not** add a `mesh` scope.
- Node-link is **not** “gateway-scoped so the primary can use it.” Security is operational: dedicated mint, rotate+QR once, do not reuse a human’s daily proxy token.
- Browser never holds or dials node-link credentials.

## The 10 — locked defaults

1. **Catalog freshness** — TTL ~**10 minutes**. Probe on node **add / wake**; **manual refresh** on Nodes/Models. When TTL expires, mark **stale** but **keep last-known** models (stale ≠ empty). No aggressive poll loop.

2. **Same-provider identity** — Merge key = **`(providerType, modelId)`**. Upstream **name** is a backend label only. Two accounts of the same type exposing the same model id = two backends under one catalog entry.

3. **Cooldown layers** — **Instance** cooldown on **429/5xx** for that backend. **Whole-node** cooldown only on **unreachable / transport / auth** failure to the worker. Do not cool the whole node for a single upstream 429.

4. **Sticky sessions** — **Off** for first slice (free pick / failover every request). Affinity later optional.

5. **Playground** — Local primary only; **default = auto mesh**. Optional **pin** = debug/override. No node-token-in-browser, no direct worker dial.

6. **Fate of `/gateway`** — **Remove entirely.** Mesh is `/v1` + node-link tokens only.

7. **Scopes** — Keep enum **`proxy` | `gateway` only**. No new `mesh` scope. Node-link = worker **`proxy`** dedicated token. Path that mattered for clients is **`proxy` → `/v1`**; `gateway` path removed with `/gateway`.

8. **Sub-nodes** — **Deferred.** One hop primary → worker only.

9. **Trust** — Effective catalog for a node = **advertised models ∩ worker token allowlist** (upstreams/models). Never surface a model the stored link token cannot call.

10. **UI map**
    - **Nodes** — inventory, probe/wake, Scan/paste, rotate entry.
    - **Policies** — softCap / enable / cooldown-related caps (existing Nodes policy type); not a second caps system.
    - **Models** — merged catalog with “via local | via node:…” provenance.
    - **Sessions** — **Dashboard** | **Gateway** tabs: Dashboard = pair/dashboard credentials; Gateway tab = **node-link** credential lifecycle (mint/rotate/QR on worker; Scan/refresh visibility on primary). Tab name is product language for linking — **not** the removed `/gateway` HTTP path.

## Downstream surfaces

| Surface | Behavior |
|---------|----------|
| **Playground** | Primary `/v1` only; auto mesh; optional pin; never uses link token in browser |
| **Models** | Merged catalog from primary; probe/refresh server-side with link token |
| **Capture / pair / dashboard auth** | Unchanged; not node-link tokens |
| **CLI** | Local checks stay local; remote capacity still goes primary → worker |

Extra primary→worker latency for remote backends is intentional (central catalog, policy, failover). Skipping the hop would leak the link secret and bypass primary controls.

## Credentials + Sessions UX (implementation slice 1)

- Per registration / per control-plane **link token** on the worker; rotate like pair (show once + QR).
- Primary **Nodes**: Scan (and paste) to add/refresh node credential.
- Sessions tabbed like Policies: Dashboard | Gateway (link credentials).
- CLI: link credential rotate aligned with pair rotate (QR where pair already has it). Exact command names in implementation (`nodes rotate` vs worker `token rotate` surfaced in Gateway tab).

## Non-goals (first slice)

- Nested sub-nodes / multi-hop mesh.
- New token scope (`mesh`).
- Sticky conversation affinity.
- Keeping `/gateway` as a compatibility client entry.
- Shared global gateway secret across control planes.

## Phased delivery

1. **This doc** — locked (done when filed).
2. **Creds UX** — Sessions Gateway tab + worker link mint/rotate + QR/Scan on Nodes (no routing change yet).
3. **Catalog merge + probe** — TTL, trust intersection, Models provenance.
4. **Provider-first routing on `/v1`** — backend pick + instance/node cooldown/failover.
5. **Remove `/gateway`** — path, pool attach CLI, docs; playground pin + docs for auto mesh.
6. Fold durable notes into `systems/nodes.md` (and related) on ship; receipt under `shipped/`.

## Relationship to shipped work

Phases 1–5 inventory (nodes.json, softCap, probe, wake, fingerprint, Sessions, one-port service) **remain**. Intelligence moves from “pick a node for all traffic via `/gateway`” to “pick a backend for this model on `/v1`.” Removing `/gateway` is an explicit product decision of this phase, not a silent renumber of old receipts.
