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

1. **Merge to one listen port.** Pool becomes a locked subpath on the main service: **`/gateway`**, same process, default **7410**. Deprecate the 7412 daemon after Phase 5. `ocproxy gateway *` becomes an alias / status helper, not a second process.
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
8. **CLI vs web:** Web = edit/change. CLI = `remove`/`rm` then `add` for field changes; declare flags on `add`; no new edit command surface.
9. **Sessions CLI:** `sessions list`, `sessions revoke all`, `sessions revoke <id>`; `pair logout` = revoke-all. Dashboard auth sessions only.
10. **SEO:** `apps/web` noindex/disallow. `apps/docs` public + **`llms.txt`** / **`llms-full.txt`** (not `llm.txt`).

## Node reachability

A node URL is anything that hits the worker’s **proxy 7410**:

- `http://100.x.x.x:7410` (Tailscale)
- Cloudflare quick/named tunnel to that worker’s 7410
- other private/public hosts

Gateway (today 7412, later `/gateway`) only needs that URL reachable from the primary and `/health` OK.

## Out of scope for this program

- npm trusted-publisher / release tag unless asked
- Changing pick/cooldown algorithm beyond mounting it on `/gateway`
- Full recursive multi-hop pool UI before fingerprint + flat list work

## Execute

Phases 1 → 5 in [`README.md`](./README.md). Phase 1–4 can ship before Phase 5.
