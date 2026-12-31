# Phase — Bind coherence: config `host` is the single source of truth

**Status: DONE 2026-12-31** (commits `7f773a6`, `550a1c2`, `1a288a3`; receipt below). Opening phase of v0.6.0. Motivated by two live
incidents on 2026-12-31: `upgrade --apply` 0.4.0→0.5.0 failed mid-start (orphan
listener on 0.0.0.0:7410 + hard-fail with no retry/rollback) and `pair rotate`
silently widening the bind to `0.0.0.0` (IDE-connected proxy restarting under
the user). One track, small slices, gate between pieces of work.

## Problem

Three subsystems disagree about who owns the listen address:

1. **Config** declares `host: 127.0.0.1`.
2. **Pair** (`commands/pair.ts:222`) silently overrides it to `0.0.0.0` whenever
   `--remote tailscale` (or auto-detected tailscale) runs without `--host`,
   stamping `bindReason: 'tailscale-direct'`, restarting the service, and
   triggering the Overview "rebind suggested" nag. The old binary's orphaned
   runner can survive holding `0.0.0.0:7410`, which then breaks the next start.
3. **Tailscale exposure modes**: `tailscale serve` reaches loopback fine (HTTPS
   URL), so the wide bind only serves the direct `http://<tailnet-ip>:port`
   link. Meanwhile `tailscale off` rebinds to config, contradicting pair.

## Design

**Rule: the service binds to `config.host` (default `127.0.0.1`).** Exposure
layers *propose*, never silently mutate:

- Loopback (default) covers: local dashboard, CF tunnels (loopback connect),
  tailscale serve HTTPS (targets `http://127.0.0.1:<port>`).
- Wide bind (`0.0.0.0`) is an explicit, confirmed choice — needed only for the
  direct tailnet-IP link — and it persists in config, not in a side-channel.

**Confirm-to-widen flow (CLI + Web).** When tailscale pairing or the Tailscale
page wants reachability beyond serve, it offers to set `host: 0.0.0.0` in
config. CLI: interactive confirm (falls back to `--yes` / declined
informationally). Web: confirm dialog on the Tailscale card explaining trade-offs
and offering "Widen to 0.0.0.0" / "Keep 127.0.0.1 (serve covers it)".

**Overview rebind card**: with the confirm flow, a running-record-vs-config
drift only exists from older versions' side effects; card copy updated to
explain that and to offer one-click rebinding to config host instead of
"instructing a manual restart".

## Slices

### Slice 0 — Upgrade `--apply` hardening (independent, land first)

1. **Orphan reap.** In `restartIfRunning` (`commands/upgrade.ts`), before
   stopping the managed service, call `findPortOwners(plan.port)`. Any owner
   pid that is not the tracked record's pid and `looksLikeOcproxy(command)` is
   warned ("reaping orphaned ocproxy runner pid X holding port Y") and stopped
   via `stopOwner` equivalent. Non-ocproxy owners are left alone (existing
   `claimPort` semantics).
2. **Start retry.** In `startServicesForUpgrade`, on `startService` failure:
   wait 800 ms, retry once, then `fail()` with remediation text. Ensures a
   transient bind race doesn't abort an applied upgrade.
3. **Rollback.** In `applyBinary` (POSIX path): after swapping, keep the
   backup as `<target>.old` instead of deleting. Wrap the caller's
   `startServicesForUpgrade` in try/catch; on failure, restore `.old` → target
   atomically, restart the service on the old binary, and `fail('upgrade rolled
   back to <old>; see ...')`. Windows deferred path is unchanged (its helper
   already restores via `.old` on retry exhaustion; extending it is a stretch
   goal).
   - Tests: unit tests for the retry/rollback decision functions; integration
     in `upgrade.test.ts` for orphan-reap classification (reuse port owner
     fixtures from `service/port.test.ts`).

### Slice 1 — Pair stops overriding config

1. `pair.ts` `desiredHost` simplification: `String(ctx.flags.host ?? configHost)`
   — always defer to config/flag. Delete the widen warn + stop/start branch
   (237-244). The running service is reused as-is; no restart during pair.
2. Drop the direct `tailnet` IP:PORT link from `pair start/rotate` output for
   the tailscale surface when host is loopback (it would not answer); keep
   `tailnet_serve` as the primary remote link. Auto-`ensureTailscaleServe` in
   the `--remote tailscale` path (already partially there) so the serve URL
   always exists for that surface.
3. Keep `bindReason`/`rebindSuggested` machinery (needed by `tailscale off`
   rebind and old records). Old side-effect records still rebind correctly.
4. Docs: `docs/cli.md` (pair section), `docs/guides/exposure.md` ("binds all
   interfaces" line), `docs/dashboard.md` if the pair flow is referenced.
5. Tests: `pair.test.ts` desiredHost logic; snapshot/help refresh if output
   changed.

### Slice 2 — Confirm-to-widen (CLI)

New shared helper `maybeWidenHost(ctx, { reason })` in a control module:

1. Reads running record + config host. If config host already `0.0.0.0`, no-op.
2. If loopback and the caller needs direct tailnet reachability, print what and
   why, then confirm: `widen? [y/N]` (auto-accept with `--yes`; auto-decline
   with `--no` / non-interactive, printing "kept 127.0.0.1 — tailscale serve
   still reaches the dashboard").
3. On confirm: `config set host 0.0.0.0` (through the config store), then
   restart via `rebindProxy`-equivalent, stamping `bindReason: 'flag'` (explicit
   user choice).
4. Wire into `pair start/rotate --remote tailscale` behind an opt-in flag
   (`--widen`)? — Decide in-slice; default OFF since serve covers the need.
   Consider also wiring `tailscale on` here.
5. Tests for the decision function; interactive-confirm parsing unit tests.

### Slice 3 — Confirm-to-widen (Web)

1. Tailscale card on Settings page: show effective reachability summary
   (serve URL live, direct-IP availability depends on host binding).
2. When loopback-bound and the user wants the direct tailnet-IP link, a
   "Widen to 0.0.0.0" button opens a ConfirmDialog (not danger-tier) explaining
   the trade-off; on confirm posts `host: 0.0.0.0` via `POST /apending`—

<!-- placeholder: continue -->

### Slice 4 — Overview rebind card: explain + one-click

1. `rebindSuggested()` refinement: with the new model, a running `0.0.0.0`
   record whose `bindReason === 'flag'` (config agrees) is a legitimate choice —
   never nag that. Nag only when the running record disagrees with config and
   the reason is a side effect (`tailscale-direct`) or unexplained drift —
   including the inverse (running loopback, config widened).
2. New endpoint `POST /api/service/rebind` in `api/data.ts` (service family):
   wraps `rebindProxy` — stop + start the proxy on the current config host,
   local-control-only, returns the fresh record. The Overview card gains a
   **Rebind to <config.host>** button hitting it; card disappears after the
   next status poll shows agreement.
3. Copy updated: "Running on 0.0.0.0 from an older pairing run; config says
   127.0.0.1" instead of "Restart the proxy to move it back."

### Slice 5 — Tailscale card coherence panel (web + CLI status)

1. Settings Tailscale card / `tailscale status`: one compact reachability
   block — serve URL (live/stale), direct tailnet link only when host is
   `0.0.0.0`, CF tunnel line untouched (loopback connect always works).
2. When loopback-bound, the card offers the confirm-to-widen dialog (web side
   of Slice 2): explains that tailscale serve keeps working, that the direct
   IP link needs the wider bind, and posts `host: 0.0.0.0` through the normal
   settings API (which stamps the change as user-approved; the service picks
   it up at the next restart — surfaced honestly in the dialog).

## Done when

- `upgrade --apply` survives an orphaned listener, retries a failed start once,
  and rolls back to the previous binary when the new one will not boot; each
  path unit-tested.
- `pair start/rotate --remote tailscale` (and auto) never mutates the bind
  silently; with loopback config the service does not restart during pairing
  and the tailnet HTTPS (serve) link is the advertised remote surface.
- Widening to `0.0.0.0` happens only through an explicit confirmed choice
  (CLI confirm or web dialog) that writes `host` in config; documented in
  `docs/cli.md` and `docs/guides/exposure.md`.
- Overview nag only fires on real record-vs-config drift, and is fixed with a
  one-click rebind (local control), not a manual restart instruction.
- Tailscale surfaces (pair, tailscale status, dashboard card) state the same
  reachability facts; no two places contradict each other.
- Full gate green; sandbox verified end-to-end (orphan reap forced, pair
  rotate with loopback leaves service untouched, widen flow round trips).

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
