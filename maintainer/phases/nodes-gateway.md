# Nodes, gateway, egress, sessions, SEO, one-port merge

**Status: LOCKED (2026-12-15).** Do not re-litigate without an explicit plan change.

Source plan (Cursor): `nodes_gateway_parity_b6cb453b.plan.md`.

## Why gateway was a separate port

| Piece | Role today |
|-------|------------|
| `service` on **7410** | Proxy + dashboard + `/v1` |
| `gateway` on **7412** | Separate process; load-balances to other machines’ **7410** proxies |
| cloudflared / Tailscale Serve | Ingress → usually **7410** only |

CF/Tailscale on the primary front 7410, so a pool on 7412 was easy to miss. That split was an implementation shortcut, not the product end state.

### Who runs what

- **Primary (PC):** `service`; owns `nodes.json`; local `/v1` + (today) optional `gateway` on 7412; after Phase 5, pool at `/gateway` on the same service.
- **Worker (azvps):** `service` only. Register it on the primary with a Tailscale or Cloudflare URL to **that worker’s 7410**.
- **Who hits the pool:** clients that should use a **node pool** (token with `gateway` scope). Token with `proxy` scope hits that machine’s own `/v1`.

## Locked decisions

1. **Merge to one listen port.** Pool becomes a locked subpath on the main service: **`/gateway`**, same process, default **7410**. Deprecate the 7412 daemon after Phase 5. Autostart is **`service enable`** — no separate gateway supervisor. Control is Tailscale-shaped: **`gateway on|off`** (`up|down` aliases); persist `gateway.enabled` (default **true**). When off, `/gateway*` returns **404** (detached path); service keeps running. `start`/`stop` map to on/off (never spawn 7412).
2. **Merge is the right move:** one pair/CF/Tailscale surface; one `service start`; shared failure domain is fine.
3. **Primary vs worker** as above.
4. **Node capability** = whatever the **node token** allows (`upstreams` / scopes). Not hard-coded free-only. Free-only = mint with `--upstreams opencode-free`.
5. **Host fingerprint** on node list (CLI + web), not full `uname -a`:
   - `os` (linux/darwin/win32)
   - `arch` (x64/arm64)
   - `hostname` (short)
   - `user` (account / home basename, e.g. `amf`)
   - optional `parent` / `via` for provenance
6. **Hierarchy:** primary keeps a flat operable list. Workers may later advertise children imported onto the primary with `parent: <worker>`. v1 of merge = flat + fingerprint; nested import is follow-on.
7. **URLs:** `service start|status` always shows local bind URL. `pair` / tunnel / tailscale expose the **one** service surface. Until Phase 5, document 7412 honestly.
8. **CLI / web / API share one model (supersedes remove+add-only CLI).** Field changes and ops exist in all three: API is source of truth; web visualizes; CLI proves (`nodes add|rm|set|enable|disable|probe|wake|rotate`, same for egress where relevant). Thin `set`/`update` leaves that call the same PATCH path as the dashboard — no surface-owned business logic. *(Old lock “CLI = remove then add only” is replaced by the 2026-12-15 architecture note.)*
9. **Sessions CLI:** `sessions list`, `sessions revoke all`, `sessions revoke <id>`; `pair logout` = revoke-all. Dashboard auth sessions only.
10. **SEO:** `apps/web` noindex/disallow. `apps/docs` public + **`llms.txt`** / **`llms-full.txt`** (not `llm.txt`).

## Node reachability

A node URL is anything that hits the worker’s **proxy 7410**:

- `http://100.x.x.x:7410` (Tailscale)
- Cloudflare quick/named tunnel to that worker’s 7410
- other private/public hosts

Gateway (today 7412, later `/gateway`) only needs that URL reachable from the primary and `/health` OK.

## Architectural principles (2026-12-15 addendum)

Design toward Phase 5. Temporary 7412 is fine through Phase 4 only if it tears out cleanly.

1. **Gateway is policy; nodes are inventory/state.** Structure data, APIs, CLI, and web around health, readiness, cooldown, quota exhaustion, failover, routing, prioritization, load balancing, and reachability — not static records. A node moves across states (`ready` / `probing` / `cooling` / `quota-capped` / `unreachable` / `disabled`). The pool routes on **state**, not presence.
2. **One model across API / CLI / dashboard.** No CLI-only or dashboard-only business logic. Field mutation **and** operational capabilities (set/update, enable/disable, probe, wake, rotate, gateway status, health inspection, failover visibility) land in all three. CLI proves behavior; dashboard visualizes the same behavior.
3. **One service, one port.** After Phase 5: `/v1/*`, `/api/*`, `/gateway/*` on the same runtime. Favor **route ownership** over process ownership. Users should not need a second gateway daemon/port/host.
4. **Failure first.** Status must explain **why** a node is unavailable (unreachable, slow, rate-limited, cooling, 429/5xx, disabled, recovering) — never only “offline”. Gateway behavior stays predictable under failure.
5. **Local-first.** One machine / one service / one user remains excellent. Remote workers and pooled quotas are enhancements; local satisfaction stays first-class when it can serve the request.
6. **Sessions stay the control plane.** Pair / Tailscale / CF / SSH already remote-manage the service. Gateway management inherits auth, revocation, session limits, and auditability from the dashboard session model — do not bypass it.
7. **Product simplicity.** Distributed internals, simple UX: install → doctor → `service start` → `pair start`. Everything else is a capability of the same product.

## Out of scope for this program

- npm trusted-publisher / release tag unless asked
- Changing pick/cooldown algorithm beyond mounting it on `/gateway` (expose reasons/state; don’t invent a new picker)
- Full recursive multi-hop pool UI before fingerprint + flat list work
- Inventing a large sessions CLI beyond list / revoke-all / revoke-id (Phase 3)

## Execute

Phases 1 → 5 in [`README.md`](./README.md). Phase 1–4 can ship before Phase 5.
