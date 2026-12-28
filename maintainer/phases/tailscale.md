# Phase — Tailscale lifecycle (open)

**Status: OPEN (doc only).** Verified against `apps/cli/src/commands/tailscale.ts` and
`pair.ts` on 2026-12-28.

Related: [`tunnel.md`](./tunnel.md) (cloudflared side of exposure).

## Why

`ocproxy tailscale` wraps the tailscale CLI, but on/off only touch the tailnet
connection, and pairing leaves exposure behind after you turn it off:

- `tailscale off` runs `tailscale down` only. The `tailscale serve` config lives in
  tailscaled and comes back on the next `up`, so `off` → `on` silently re-publishes
  `https://<host>.ts.net` → `127.0.0.1:<port>`.
- `pair` with `--remote tailscale` (or `auto` when a tailnet IP exists) restarts the
  service on `0.0.0.0` so `http://100.x.y.z:<port>` works. Nothing ever moves it back.
  Observed: `service status` shows `host 0.0.0.0` while `config.host` is `127.0.0.1`.
  After `tailscale off` the proxy still listens on every interface (LAN included).
  The data plane still needs tokens and the dashboard still needs a session, but the
  bind no longer matches the config the user set.
- `tailscale reset` (alias `serve-stop`) runs `tailscale serve reset`, which wipes **all**
  serve handlers on the machine, not just ocproxy's.

## Scope

1. **`tailscale off` stops ocproxy's exposure, then the tailnet.** Order: remove
   ocproxy's serve handler → `tailscale down`. Report both steps.
2. **Scoped serve removal.** Remove only the handler pointing at ocproxy's port
   (`tailscale serve --https=443 off` or the equivalent for the recorded target), and
   leave other serve config alone. `reset` keeps the "wipe everything" meaning but says so.
3. **Bind follows exposure.** Record *why* the service is on `0.0.0.0` (e.g.
   `bind_reason: tailscale-direct` on the service record). On `tailscale off`, offer to
   restart on `config.host` (default yes when the reason is tailscale-direct). Make the
   restart explicit; it invalidates pairing links.
4. **`tailscale on` stays minimal.** `tailscale up` only; re-serving is `pair --serve`
   or `tailscale serve`, so turning the tailnet on never re-exposes the dashboard
   implicitly. Show a hint when a previous ocproxy serve handler was removed.
5. **Status truth.** `tailscale status` and `service status` show: tailnet state,
   whether serve targets the *running* port, bind address vs configured host, and
   whether the dashboard is exposed on that surface (`ui.expose_tailscale`).

## Not doing

- Managing ACLs, Funnel, or tailnet auth keys.
- Binding to the tailscale interface IP only (worth considering later; Tailscale IPs
  change on re-auth and WSL2 has its own NAT quirks).

## Affected

- `apps/cli/src/commands/tailscale.ts` — `on`/`off`/`reset`, scoped serve removal.
- `apps/cli/src/commands/pair.ts` — record bind reason when switching to `0.0.0.0`.
- `apps/cli/src/services.ts` — `ServiceRecord` gains an optional bind reason.
- `apps/cli/src/registry.ts` + help snapshots — `off` flags (`--keep-serve`,
  `--keep-bind`), updated summaries.
- Docs: `docs/guides/exposure.md`, `docs/guides/pairing.md`.

## Risks

- `tailscale serve` CLI syntax has changed across versions (`serve --bg`, `serve …
  off`). Detect the installed version's behavior and fall back to a clear error.
- `tailscale down` on a shared machine affects other users of the tailnet connection.
  `off` should say what it is about to do in non-JSON mode.
- Restarting the service drops in-flight requests and invalidates pairing links.

## Testing

- Unit with a fake `process.run`: `off` issues scoped serve removal then `down`; a
  failed serve removal still runs `down` and reports a partial result.
- Bind reason survives a service record round-trip; `off` proposes the restart only
  when the reason is tailscale-direct.
- Manual on a real tailnet: pair via serve → `tailscale off` → `.ts.net` URL dead, other
  serve handlers intact → `tailscale on` → URL still dead until `pair --serve`.

## Done when (implementation)

- `tailscale off` leaves no ocproxy serve handler and (by default) no `0.0.0.0` bind
  that the user didn't configure.
- `tailscale on` never re-exposes the dashboard by itself.
- Status output shows bind vs configured host and serve target vs running port.

## Open questions

1. Should `off` also `tailscale down`, or only remove ocproxy's exposure (serve + bind)
   and leave the tailnet up for other apps? Current ask: stop both. Proposed default is
   both, with `--keep-tailnet`.
2. Auto-restart on `config.host` after `off`, or prompt/flag only?
