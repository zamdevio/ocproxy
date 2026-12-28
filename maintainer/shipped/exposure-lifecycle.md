# Exposure lifecycle (2026-12-28)

Phases: [`../phases/tunnel.md`](../phases/tunnel.md),
[`../phases/tailscale.md`](../phases/tailscale.md),
[`../phases/dashboard-sessions.md`](../phases/dashboard-sessions.md) (each keeps its open work).

- **Control modules.** `tunnel-control.ts` and `tailscale-control.ts` own the lifecycle
  and never print or exit; they throw `ControlError` (`control.ts`). The CLI wraps them
  with `controlOrFail`, the dashboard API returns 400. Same code path for both.
- **Tunnel.** `ensureTunnel` keeps a healthy tunnel of the configured mode and port and
  validates named setup before stopping anything. `pair --tunnel` keeps a named tunnel
  (same pid, hostname link, labelled stable) and only rotates quick ones. Legacy
  records read the named target port from `cloudflared.yml` instead of restarting.
- **Tailscale.** `off` removes ocproxy's serve handler(s), then `down`; a dormant handler
  on a stopped tailnet gets a brief `up` → remove → `down`. `on` is `up` only. Service
  records carry `bindReason`, so `off` restores `config.host` after pairing moved the
  bind, but never undoes an explicit `--host`. `serve-stop` is scoped; `reset` is the
  wipe-all. `status` is read-only.
- **Sessions.** Each dashboard session records `surface` + `host` (legacy rows are
  `unknown`). Optional remote sliding TTL and explicit absolute cap. `tunnel stop` /
  `tailscale off` report still-valid sessions and take `--revoke-sessions`
  (`ui.revoke_on_unexpose`). `sessions revoke remote|cloudflared|tailscale|outside`.
- **Dashboard parity.** Cloudflared, Tailscale, and Sessions pages expose every action
  above; the Tailscale API restarts its own service via a detached
  `service restart` after replying.
- **Verified live.** `pair url --tunnel` kept the named tunnel; `tailscale off` removed a
  dormant handler and a stale-device handler and left the tailnet stopped; `on` did not
  re-serve; a session paired through a tunnel host recorded `cloudflared` and a scoped
  revoke ended it while the local session stayed valid.
- **The oc.zamdev.dev scare** was a persisted session cookie on a stable hostname, not a
  bypass (probe table in `dashboard-sessions.md`). The surface column and revoke-on-stop
  are the fix.

Tests: `tunnel-control.test.ts`, `tailscale-control.test.ts`, `dashboard-sessions.test.ts`.
