# access-tiers — permission matrix per surface

Status: PLANNED · no code yet · agreed 2026-12-31

## Why

Today a dashboard surface is all-or-nothing: `ui.expose*` gates the whole
dashboard, and once exposed every signed-in surface gets the same write
powers. A public URL (cloudflared tunnel, tailnet node outside the host)
can clear data, edit upstreams, and mint tokens by default. We want the
**local surface to stay full-power** while **public surfaces start
read-only** with an explicit opt-in per capability — a smaller default
attack surface.

## Naming

- Phase: `access-tiers` (this doc).
- Config namespace: `ui.access.<surface>.<capability>` (drafted below).
- The dashboard card lives in Settings → General: "Public surface access".

## Model

Two axes:

1. **Surface class** — `local` (127.0.0.1 loopback peer), `tailnet`,
   `cloudflared`/tunnel, `outside` (matches the existing
   `remoteSurface(req)` classification; local already bypasses gating in
   `dashboardBlocked`).
2. **Capability** — what a session may do on that surface:

| Capability | Covers | Default (public surfaces) |
| --- | --- | --- |
| `view` | Read every page, status, metrics, inspector traces | allow |
| `manage-data` | Retention clear, clear per store, Sweep orphans, inspector Clear traces | deny |
| `manage-upstreams` | Provider CRUD (upstreams) | deny |
| `manage-tokens` | Token CRUD, mint pairing links | deny |
| `manage-exposure` | `ui.expose*` toggles, tunnel lifecycle (start/stop/teardown) | deny |
| `manage-settings` | Port, host, session TTLs, tools mode, harness prompt, CORS | deny |

`local` is hard-wired full access (not user-editable — you can lock
yourself out of the editor otherwise). Tailnet defaults to the same
read-only matrix as tunnels; the user can raise it per capability.

## Behavior when denied

- The write control stays visible but disabled with an info icon (this is
  the same UX the "Start ocproxy on login" info dialog introduces).
- Clicking a disabled destructive button (Clear data, Clear traces,
  Sweep orphans) opens a dedicated dialog: what it would do, why it is
  denied here, and where to change it (Settings → General → Public
  surface access, or `ocproxy config set ui.access.cloudflared.manage-data true`).
- The server enforces too: control endpoints re-check
  `surfaceCapability(req, capability)` and answer 403
  `{code: 'capability_denied', capability}`. The client banner maps that
  to the same dialog. UI hiding is convenience; the 403 is the boundary.

## Server shape

- `packages/core/src/config.ts`: add the `ui.access` schema
  (default-deny writes for non-local surfaces, default-allow `view`).
- New `packages/proxy/src/surface.ts` (or reuse the remote-surface
  helper): `surfaceCapability(req, config, capability): boolean`.
- `apps/cli/src/control/*`: every mutating endpoint gains the check with
  its capability tag; list/status endpoints gain the `view` check only
  when the dashboard is exposed at all (unchanged gating otherwise).
- Keep `dashboardBlocked` as the outer gate; tiers are a second layer
  *inside* an exposed dashboard. Exposed-but-read-only is a supported
  end state (e.g. a shared status tunnel).

## UI shape

- `Settings.tsx` General card: one row per public surface (tailnet,
  cloudflared, outside) × capability, two-state control (deny/allow)
  with the default marked. Autosaves like the Free-lane card. Local row
  shows "full access" as fixed text.
- Disabled-with-reason pattern (reusable `DisabledReason` component:
  info icon + dialog) applied to: Settings retention/clear controls,
  inspector trace clear + capture switch, providers/tokens pages,
  tunnel page controls.
- Deep-link the dialogs' "where to change it" button to
  `#/settings#public-access`.

## Slices

1. `access-tiers-0` — schema + `surfaceCapability` + server-side 403s on
   the destructive control endpoints (storage clear, sweep, retention,
   inspector clear). No UI yet; tests prove a tunnel session gets
   `capability_denied` while loopback succeeds.
2. `access-tiers-1` — `DisabledReason` component + info-icon dialogs on
   the Settings destructive controls and inspector Clear traces.
3. `access-tiers-2` — providers/tokens/tunnel pages get the same
   disabled-with-reason treatment; pairing-token mint gated by
   `manage-tokens`.
4. `access-tiers-3` — Settings General "Public surface access" matrix
   card with autosave; config digest/docs updated.
5. `access-tiers-4` — server answers `capability_denied` with enough
   context that the client dialog renders without a second probe;
   e2e pass on tailscale + cloudflared surfaces.

## Not doing

- Per-token or per-user permissions (sessions are the unit).
- Time-limited grants; a toggle is enough for this scale.
- Making `local` itself configurable — always full access.

## Decisions

- 2026-12-31: deny-by-default for every write capability on public
  surfaces; `view` stays open so a shared status tunnel still works.
- 2026-12-31: server-side enforcement is the boundary; UI affordances
  (disabled + dialog) are guidance, not the gate.
