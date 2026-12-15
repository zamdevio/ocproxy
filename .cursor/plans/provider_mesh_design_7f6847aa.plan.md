---
name: Provider mesh design
overview: "Provider-first multi-node mesh: primary merges local + worker backends for the same model on /v1, with per-backend cooldown/failover. Worker enrollment via nodes rotate (show-once + QR); primary Scan/paste into nodes.json. Sessions Nodes tab manages minted enrollment tokens. Scopes are proxy only. All 10 design items locked."
todos:
  - id: design-doc
    content: Write design doc under maintainer capturing locks + the 10 resolved defaults (no open TBDs)
    status: completed
  - id: creds-ux
    content: Sessions single-page; Nodes mint/QR + Scan; nodes rotate vocabulary
    status: completed
  - id: catalog-merge
    content: Merged catalog by (providerType, modelId); TTL+probe; trust = advertise ∩ token
    status: completed
  - id: provider-routing
    content: Primary /v1 backend pick; instance cooldown on 429/5xx; node cooldown on unreachable
    status: completed
  - id: sessions-nodes-tab
    content: Worker Sessions Nodes tab — allowlist, last-used, rotate/revoke
    status: completed
  - id: playground-docs
    content: Playground auto mesh + optional pin; docs describe /v1 mesh only
    status: completed
isProject: false
---

# Provider-first mesh (design lock-in)

**Design doc:** [maintainer/phases/provider-mesh.md](/home/amf/Tools/ocproxy/maintainer/phases/provider-mesh.md)

## Locked decisions

### Routing locus — **A (provider-first)**
- Primary `/v1` owns a **merged catalog**: `(providerType, modelId) → [backends…]`.
- Normal client tokens stay dumb; primary picks a **backend instance**, cools that instance on 429/5xx, fails over to another backend that still has the same model.
- Nodes are capacity/quota behind the catalog. Playground **pin node** is override/debug, not the default path.

### Worker allowlists — **A (dedicated enrollment on the worker)**
- Worker mints via **`nodes rotate`** (show once + QR), same family as **`pair rotate`**.
- Primary stores that token on the node record (Scan / paste / enroll). Worker enforces policy via existing client policy.
- **Reject** one global shared secret across all control planes.

### Credentials + Sessions UI
- **Per registration** enrollment secret on the worker; rotate like pair (show once + QR).
- Primary **Nodes** page: **Scan** (and paste) to add/refresh a node credential.
- **Sessions** page is tabbed:
  - **Dashboard** — pair/dashboard session list + settings.
  - **Nodes** — enrollment tokens this worker minted for primaries (allowlist, last-used, rotate/revoke).
- CLI: **`nodes link` / `nodes enroll` / `nodes rotate`**.

### Explicit non-goals for first mesh slice
- Nested sub-nodes: **out of scope** — one hop primary → worker only.
- Expanding scopes beyond `proxy`.
- Sticky conversation affinity: **out of scope** for first slice.
- Browser/playground never holds or dials enrollment secrets.

### Token scopes & hops

Scopes are **path gates on the machine that receives the request**. Scope enum is **`proxy` only**.

**Two different tokens, two machines:**

1. **End-user / app / playground token** — minted on the **primary**; needs **`proxy`** for `/v1`.
2. **Node enrollment** — minted on the **worker** (`proxy` + narrow allowlist), stored on primary; primary presents it to worker `/v1`.

```mermaid
flowchart TB
  app[App_or_Playground]
  primaryClient[PrimaryClientToken_proxy]
  primary[Primary_7410]
  catalog[MergedCatalog]
  local[LocalUpstream]
  nodeTok[StoredNodeToken]
  worker[Worker_7410_v1]
  workerPolicy[WorkerClientPolicy]

  app -->|Bearer primaryClient| primary
  primary --> catalog
  catalog --> local
  catalog -->|Bearer nodeTok| worker
  worker --> workerPolicy
```

### Downstream surfaces

- **Playground** — local primary `/v1` only; auto mesh; optional pin debug; no enrollment token in browser.
- **Models** — merged catalog; probe/refresh server-side with stored node token.
- **Sessions** — Dashboard | Nodes (enrollment creds) tabs.
- **Capture / pair** — unchanged.
- **CLI** — local checks stay local; remote capacity still hops primary → worker.

## The 10 — locked defaults

1. **Catalog freshness** — ~10m TTL; probe on add/wake + manual refresh; stale keeps last-known.
2. **Same-provider identity** — merge key `(providerType, modelId)`; names = backend labels only.
3. **Cooldown layers** — instance on 429/5xx; whole node only if unreachable/auth fail.
4. **Sticky sessions** — off for first slice.
5. **Playground** — auto mesh; optional pin; primary only.
6. **Data plane** — mesh on **`/v1` only**.
7. **Scopes** — `proxy` only; enrollment = worker `proxy`.
8. **Sub-nodes** — deferred; one hop only.
9. **Trust** — advertised ∩ token allowlist.
10. **UI map** — Nodes (primary inventory + Scan) / Sessions Nodes tab (worker minted list) / Policies / Models provenance.

## Phased delivery

1. **Design doc** — maintainer/phases/provider-mesh.md.
2. **Creds UX**: Sessions tabs + worker mint/rotate + QR/Scan on Nodes.
3. **Catalog merge + probe**: TTL, trust intersection, Models provenance.
4. **Provider-first routing on `/v1`**: backend pick + cooldown/failover.
5. **Worker Sessions Nodes tab** + docs for `/v1` mesh.

## Relationship to shipped nodes work

Phases 1–5 inventory (nodes.json, softCap, probe, wake, fingerprint, one-port service) remain. Mesh picks a backend for this model on `/v1`.
