# SHIPPED — provider-first mesh session

Receipt for work landed on `main` this session. **No release or tag.**

## What shipped

| Area | Summary |
|------|---------|
| **Design** | Locked provider-first mesh in `maintainer/systems/provider-mesh.md` (+ Cursor plan under `.cursor/plans/`). |
| **Creds UX** | Worker **`nodes rotate`** mints/replaces enrollment (show-once + QR). Primary **`nodes enroll`** / Nodes → Scan/paste stores token in `nodes.json`. Soft-cap usage uses **`nodes reset`** — rotate never clears soft caps. |
| **Sessions** | Single Sessions page: Dashboard \| Nodes. Worker Nodes tab lists minted enrollment tokens (allowlist, last-used, rotate/revoke). |
| **Catalog** | Merged `(providerType, modelId)` catalog with ~10m TTL, probe on add/wake, trust = advertise ∩ token; Models provenance. |
| **`/v1` routing** | Primary backend pick, instance cooldown on 429/5xx, whole-node cooldown on unreachable; hops with stored node token. |
| **`/gateway` removal** | Handler, CLI, pool mount, tests, and live docs scrubbed — mesh is `/v1` only (no deprecation language). |
| **Playground** | Auto mesh by default; optional debug pin UI + docs (`docs/guides/playground.md`). |

## Commands (enrollment)

- `ocproxy nodes rotate [NAME]` — worker: mint or replace enrollment secret + QR  
- `ocproxy nodes enroll '<json>'` — primary: write/refresh `nodes.json`  
- `ocproxy nodes reset [NAME]` — clear soft-cap **usage** + cooldown (policy), not credentials  

## Notable commits (this session)

Design refresh → Nodes mint/QR/Scan → CLI/core enroll APIs → catalog merge → `/v1` mesh routing → `/gateway` teardown → Sessions Nodes tab → Policies/EntityPicker → Overview/Logs polish — then this naming/docs/SHIPPED pass.

## Follow-ups (not this receipt)

- Nested sub-nodes / sticky sessions remain explicit non-goals.

## Addendum — node token as session token

Node enrollment credentials are **first-class session tokens** on the worker:

- **`nodes rotate` mints a new token** (does not replace). Multiple node-session
  clients coexist, each with allowlist, `issued_at`, and expiry (default **30d**;
  `--expires never` / `--never-expires` for service credentials).
- **Sessions → Nodes** lists them with allowlist, last-used, expiry; **Mint new**
  / **Revoke** match pair/session management (rotate = mint-new from template).
- Enrollment carries a stable **`host_id`** (public fingerprint). Primary
  `nodes.json` keeps **one entry per host** with a **`tokens[]`** array; re-enroll
  merges instead of duplicating (“node already exists as X”).
- Catalog / `/v1` mesh uses the first enrolled bearer for that node backend.
