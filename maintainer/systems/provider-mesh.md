# Provider-first mesh (design)

**Status:** design locked; core mesh slice shipped (see [`../shipped/provider-mesh.md`](../shipped/provider-mesh.md)).  
**Cursor plan:** `provider_mesh_design_7f6847aa`  
**Extends:** nodes inventory + softCap/probe/wake from phases 1–5.

## Goal

Treat registered workers as **backends behind models** (providers in the catalog), not as a separate client product. Primary owns a merged catalog, picks a backend per request, fails over with cooldown. Workers enforce their own client-token policy. Enrollment secrets use **`nodes rotate`** — same show-once / QR family as **`pair rotate`**.

## Vocabulary

| Prefer | Avoid |
|--------|--------|
| **`nodes rotate`** (worker: mint/replace enrollment secret, show once + QR) | `nodes link` (retired) |
| **`nodes enroll`** (primary: paste/scan into `nodes.json`) | Surfacing the secret in the primary UI |
| **`nodes reset`** (clear soft-cap **usage** + cooldown) | Treating soft cap as part of credential rotate |
| **Stored node token** (primary `nodes.json` field next to URL) | Inventing a second token product name |
| **Node backend** / provider-via-node | A second client data-plane path |

## Locked architecture

### Routing locus — provider-first (A)

- Primary **`/v1`** is the only client data-plane entry for mesh.
- Catalog key: `(providerType, modelId) → [backends…]`.
- Backend instances: `local:<upstreamName>` or `node:<nodeName>/<upstreamName>`.
- **Nodes are providers** in that catalog — same merge key, same cooldown/failover rules as local upstreams; remote transport uses the stored node token as bearer to the worker’s **7410**.
- Client tokens stay dumb. Primary picks backend, cools instances, fails over to another backend that still has the same model.

### Worker allowlists — `nodes rotate` (A) — multi-token session model

- **Worker is the source of truth.** Node tokens are **session tokens**: each
  **`nodes rotate`** mints a **new** node-session client (show-once + QR, same
  family as `pair rotate`). It does **not** replace an existing client.
- Each token has its own allowlist, **`issued_at`**, and **`expires_at`**
  (default **30 days**; `never` is a per-token option for service credentials).
- That reveal is the **only** full visibility of the plaintext secret.
- Primary receives it via **Scan or paste**, stores it under **one node entry**
  in **`nodes.json`** (`tokens[]` + legacy `token`), keyed by stable **`host_id`**
  from the worker fingerprint. Re-enrolling the same host merges tokens and
  reports **node already exists as X** instead of duplicating the entry.
- Mesh hops use a stored bearer (`tokens[0]` / legacy `token`) as
  **`Authorization: Bearer …`** to that worker’s **7410**.
- Primary **never** displays secrets again and **never** sends them to the browser.
- **Revoke** removes one worker-side client; other coexisting tokens stay valid.
- **`nodes rotate` does not reset soft caps.** Soft cap (`softCap`) and today’s
  usage (`usedToday`) are **policy state**. Use **`nodes reset`** / Nodes → Reset
  for usage/cooldown; **`nodes set --cap`** / Policies for the cap.
- Worker enforces policy via existing client policy — no parallel “node accept” config.
- **Reject** one global shared secret across all control planes.

Commands: **`nodes rotate`** (worker mint-new) and **`nodes enroll`** (primary Scan/paste / merge). Soft-cap counters: **`nodes reset`**.

### Worker Sessions → Nodes tab (locked)

Symmetric to the primary’s **Nodes** inventory, but for **outbound node-session tokens this worker minted for primaries**:

- On the **worker**, **Sessions** has a **Nodes** tab (not the primary’s remote inventory).
- That tab lists **every node-session token**: allowlist (upstreams/models),
  **last-used**, **expiry**, and per-token **mint new** / **revoke** (same
  management pattern as pair/session tokens).
- The **primary never sees this list** — it only holds secrets it enrolled into
  `nodes.json` (possibly several per host).
- This is the **worker-side counterpart to `nodes rotate`**: mint/QR still
  show-once; ongoing management lives here on the worker.

**Implemented:** Sessions Dashboard|Nodes tabs; worker list API includes
allowlist + `last_used_at` + `issued_at` / `expires_at` (last-used touched on
worker `/v1` auth for node-session clients).

### Policy split

| Layer | Owner | Concerns |
|-------|--------|----------|
| **Worker token policy** | Worker | Which upstreams/models the stored token may touch; rpm; allow/deny lists |
| **Mesh policy** | Primary | Catalog merge; backend pick; instance cooldown on 429/5xx; whole-node unreachable / auth fail; failover |

### Node-as-provider flow

1. Primary owns the merged catalog.
2. Primary **probes** the worker (e.g. `/models`) under the **stored node token**.
3. Primary merges into catalog by `(providerType, modelId)`; names are backend labels only; trust = advertised ∩ token allowlist.
4. On `/v1`: primary picks a backend (local or node), applies cooldown/failover.
5. Hop to worker: primary presents stored token to worker **`/v1`**; worker runs its client policy, then upstream.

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

## Two-token model (multi-token per node)

Scopes are **path gates on the receiving machine**.

| Token | Minted on | Used by | Scope |
|-------|-----------|---------|--------|
| Primary client | Primary | Apps, playground, Models → primary `/v1` | `proxy` on primary |
| Node session (`nodes rotate`) | Worker | Primary → worker `/v1` (server-side; one or more in `nodes.json` `tokens[]`) | `proxy` on worker + per-token allowlist |

- Scope enum is **`proxy` only**. Browser never holds or dials stored node tokens.
- One primary node entry ↔ one worker host (`host_id`); many enrolled session tokens.

## The 10 — locked defaults

1. **Catalog freshness** — TTL ~**10 minutes**. Probe on node **add / wake**; **manual refresh** on Nodes/Models. Stale keeps last-known (stale ≠ empty).
2. **Same-provider identity** — Merge key **`(providerType, modelId)`**. Names = backend labels only.
3. **Cooldown layers** — **Instance** on **429/5xx**. **Whole-node** only on **unreachable / transport / auth** fail.
4. **Sticky sessions** — **Off** for first slice.
5. **Playground** — Local primary only; **auto mesh**; optional **pin** = debug. No node token in browser.
6. **Data plane** — Mesh on **`/v1` only** (no second pool path).
7. **Scopes** — **`proxy` only**; enrollment token = worker **`proxy`**.
8. **Sub-nodes** — **Deferred.** One hop only.
9. **Trust** — advertised ∩ worker token allowlist.
10. **UI map**
    - **Nodes (primary)** — remote inventory, probe/wake, **Scan/paste**, stored-token presence (never reveal again).
    - **Sessions (worker)** — dashboard sessions + **Nodes** tab listing minted-for-primary tokens (allowlist, last-used, rotate/revoke).
    - **Sessions (primary)** — dashboard sessions; empty Nodes tab if this box never minted enrollments.
    - **Policies** — softCap / enable / cooldown caps (existing Nodes policy type).
    - **Models** — merged catalog with “via local | via node:…” provenance.

## Downstream surfaces

| Surface | Behavior |
|---------|----------|
| **Playground** | Primary `/v1` only; auto mesh; optional pin |
| **Models** | Merged catalog; probe server-side with stored node token |
| **Nodes** | Inventory, Scan/paste; dual-role mint/QR when this box is a worker |
| **Sessions** | Dashboard + worker Nodes tab for enrollment management |
| **Capture / pair** | Unchanged |
| **CLI** | `nodes rotate` / `nodes enroll` (+ `nodes reset` for usage counters); local checks stay local |

## Creds UX

- Worker: **`nodes rotate`** / Sessions Nodes mint → **new** session token, show once + QR. Soft-cap counters untouched. Mint new from an existing row copies allowlist; old token stays until revoked.
- Primary Nodes: Scan/paste / **`nodes enroll`** → append under matching `host_id` (or create one entry); never show secrets again. Enroll does not reset usage (optional `--cap` only sets the policy knob).

## Non-goals (first slice)

- Nested sub-nodes / multi-hop mesh.
- Sticky conversation affinity.
- Shared global enrollment secret across control planes.

## Phased delivery

1. Design doc — locked.
2. Creds UX — Sessions Nodes tab + Scan/paste + CLI enrollment.
3. Catalog merge + probe — TTL, trust intersection, Models provenance.
4. Provider-first routing on `/v1` — backend pick + instance/node cooldown/failover.
5. Playground docs + optional pin UI — done (`docs/guides/playground.md`).
6. Fold into `systems/nodes.md` on ship; session receipt at [`../shipped/provider-mesh.md`](../shipped/provider-mesh.md).

## Relationship to shipped work

Phases 1–5 inventory (nodes.json, softCap, probe, wake, fingerprint, one-port service) **remain**. Intelligence is “pick a backend for this model on `/v1`.”
