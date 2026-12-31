# Nodes, gateway, and provider mesh

Merged from `gateway.md`, `nodes-gateway-merge.md`, and `provider-mesh.md`.
Durable maps: [`../systems/nodes.md`](../systems/nodes.md),
[`../systems/provider-mesh.md`](../systems/provider-mesh.md).

## Gateway router (historical)

The first gateway was a separate process: `packages/proxy/src/node-router.ts`
(sticky selection, least-used first, soft caps, cooldown with backoff, fallback
when everything is cooling) and `packages/proxy/src/gateway.ts` (client token
auth, forward to a node with its token, retry another node on 429/error, daily
usage). Originally `ocproxy gateway start|status|stop` on port **7412**.

## Nodes / sessions / SEO / one-port merge (phases 1–5)

- **Phase 1 (CLI):** nodes `set` / aliases / TTY polish; local URL examples; docs
  aligned with worker placeholders.
- **Phase 2 (web):** nodes edit + status reasons share the API/CLI model;
  Overview gateway panel is pool attach/detach, not a second daemon story.
- **Phase 3 (sessions):** `sessions list` / `revoke all` / `revoke <id>`;
  `pair logout` = revoke-all; dashboard session limit + last-seen.
- **Phase 4 (SEO):** web `noindex`; docs `llms.txt` / `llms-full.txt`.
- **Phase 5 (merge):** node pool in-process at **`/gateway`** on the main
  service (7410). Legacy 7412 daemon removed. Control is **`gateway on|off`**
  with `gateway.enabled` (default true); off → `/gateway*` 404. Deprecated
  `start`/`stop`/`restart` map to on/off. Autostart is `service enable` only.

## Provider-first mesh (shipped on `main`, no release or tag)

- **Design** locked in `maintainer/systems/provider-mesh.md`.
- **Creds UX:** worker **`nodes rotate`** mints/replaces enrollment
  (show-once + QR). Primary **`nodes enroll`** stores the token in
  `nodes.json`. **`nodes reset`** clears soft-cap usage — rotate never does.
- **Sessions:** single Sessions page, Dashboard | Nodes tabs. Worker Nodes tab
  lists minted enrollment tokens (allowlist, last-used, rotate/revoke).
- **Catalog:** merged `(providerType, modelId)` catalog with ~10m TTL, probe on
  add/wake, trust = advertise ∩ token; Models provenance.
- **`/v1` routing:** primary backend pick, instance cooldown on 429/5xx,
  whole-node cooldown on unreachable; hops with stored node token.
- **`/gateway` removal:** handler, CLI, pool mount, tests, and live docs
  scrubbed — mesh is `/v1` only (no deprecation language).
- **Playground:** auto mesh by default; optional debug pin UI +
  `docs/guides/playground.md`.

**Node token as session token (addendum):** enrollment credentials are
first-class session tokens on the worker. `nodes rotate` mints a new token
(does not replace); multiple node-session clients coexist, each with allowlist,
`issued_at`, and expiry (default **30d**; `--expires never` for service
credentials). Enrollment carries a stable **`host_id`**; the primary
`nodes.json` keeps **one entry per host** with a **`tokens[]`** array, and
re-enroll merges instead of duplicating ("node already exists as X"). Catalog
and `/v1` mesh use the first enrolled bearer for that node backend.

Commands: `ocproxy nodes rotate [NAME]` (worker mint + QR), `ocproxy nodes
enroll '<json>'` (primary write/refresh), `ocproxy nodes reset [NAME]`
(usage + cooldown, not credentials).

## Not doing

- Nested sub-nodes / sticky sessions — explicit non-goals.
