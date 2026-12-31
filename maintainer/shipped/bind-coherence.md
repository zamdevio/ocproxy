# Shipped — Bind coherence

**Shipped 2026-12-31.** Commits `7f773a6`, `550a1c2`, `1a288a3`, `14ad854` (opening
track of v0.6.0). Motivated by two live incidents on 2026-12-31: `upgrade --apply`
0.4.0→0.5.0 failing mid-start (orphan listener on 0.0.0.0:7410, hard-fail with no
retry/rollback) and `pair rotate` silently widening the bind to `0.0.0.0` under a
live IDE-connected proxy.

## Rule that landed

**The service binds to `config.host` (default `127.0.0.1`).** Exposure layers
propose, never silently mutate: loopback covers the dashboard, CF tunnels, and
tailscale serve HTTPS; a wide bind is an explicit confirmed choice persisted in
config, needed only for the direct tailnet-IP link.

## Receipt — DONE 2026-12-31 (`7f773a6`, `550a1c2`, `1a288a3`)

- **Slice 0 — upgrade hardening.** `orphanOwnerPids` + `reapOrphanRunners`
  (reaps ocproxy-looking runners that are neither the tracked pid nor this
  process, before stopping the managed service), start retry (800 ms, once),
  and `restoreBinaryBackup`/`rollbackFailedUpgrade` rolling back to the
  previous binary when the new one will not boot (POSIX path). Unit tests for
  orphan classification and backup restore.
- **Slice 1 — pair deference.** `pair start/rotate` binds config host or an
  explicit `--host` only; the silent `0.0.0.0` widen and its restart branch are
  gone. `tailscale-direct` remains a legacy BindReason for pre-v0.6.0 records.
- **Slice 2 — widen control.** `control/widen.ts`: `widenHost` (TTY confirm,
  `--yes`/`--no` escapes, non-interactive decline, `restart: false` variant)
  and `narrowHost`, persisting `host` and restarting with `bindReason: 'flag'`.
  Consumers wired immediately so knip stays clean: `pair start --widen`
  (opt-in, calls `widenHost` with `restart: false` so the subsequent pair start
  binds the widened config) and `tailscale off` rebind (`narrowHost`).
  `configHostOf`/`widenNeeded` decision helpers, unit-tested.
- **Slice 4 — rebind endpoint + card.** `POST /api/service` gained
  `action: 'rebind'` (restart on config host). The Overview card explains the
  legacy-pairing origin and offers one-click **Rebind to <host>**.
- **Slice 3+5 — web coherence.** `POST /api/tailscale` gained `widen`/`narrow`
  (writes config.host, schedules restart when the record differs); the
  Tailscale page gets Bind 0.0.0.0 / Bind 127.0.0.1 buttons with trade-off
  titles; the Settings host field shows a reachability hint for both states.
- Also fixed: latent `tsc` error in `Overview.tsx` upstreams coercion
  (introduced by the page-cache commit; my earlier sweep only type-checked
  `apps/cli` — the workspace-wide check caught it).
- Docs: `docs/cli.md` (bind follows config; widen paths), `docs/cli.md` pair
  section, `docs/guides/exposure.md`, `docs/dashboard.md` Tailscale row.
- Gate: biome clean, tsc x4, 489 CLI tests green, web build clean.
- Deferred to a live check: forcing a real orphan + failed boot to exercise
  rollback against a running instance (the unit layer covers the logic).
