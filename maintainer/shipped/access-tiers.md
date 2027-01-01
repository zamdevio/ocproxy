# Shipped: access tiers (per-surface capabilities)

Server-side capability boundary plus dashboard affordances shipped across four slices:

- **access-tiers-0** — `packages/core` adds `ui.access.<surface>.<capability>` (surfaces:
  `tailscale`, `cloudflared`, `outside`; capabilities `view`, `manage-data`,
  `manage-upstreams`, `manage-tokens`, `manage-exposure`, `manage-settings`).
  Loopback keeps full access. `apps/cli/src/api/access.ts` provides
  `surfaceCapability`, `requireCapability`, and `capabilityDeniedResponse`
  (`403 { code: 'capability_denied', capability, surface }`). Destructive
  control endpoints (storage sweep/clear, inspector clear, retention writes) are
  gated. `remoteSurface` moved to `apps/cli/src/api/surface.ts` so local-control
  and capability checks share one classifier.
- **access-tiers-1** — dashboard reads `surface` and `access` from `/api/session`;
  `useAccess()` exposes `can(capability)` and `reason(capability)`. Disabled
  controls now carry `DisabledReason` info dialogs, and server-side 403s open
  a global "Not allowed on this surface" dialog with a Settings deep link and
  CLI command.
- **access-tiers-2** — tokens, providers, tunnel, tailscale, and pairing token
  controls are gated by their capabilities (`manage-tokens`,
  `manage-upstreams`, `manage-exposure`, `manage-settings`) server-side and in
  the UI.
- **access-tiers-3** — Settings → General has a "Public surface access" matrix
  (surface × capability) with autosave through `/api/settings`.
- **access-tiers-4** — server responses include enough context for the client
  dialog to render without a second probe; tailscale and cloudflared opt-in
  covered by tests.

Receipts/contracts: 20 CLI access-tiers tests, web source tests, typecheck, biome,
knip, madge, expgov, build, smoke all green.
