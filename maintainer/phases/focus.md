# Phases — focus

**Contributor-only.** User docs live in [`../../README.md`](../../README.md).

## Active phase

| Phase | Doc | Status | Gate |
|-------|-----|--------|------|
| Relocation + installer | [`relocation.md`](./relocation.md) | **Shipped** | `2a3960b` → conventional rewrite |
| Hardening | [`hardening.md`](./hardening.md) | **Shipped** | Conventional commit below |
| Core layout | [`core-layout.md`](./core-layout.md) | **Active** | This phase |
| Client tokens | [`client-tokens.md`](./client-tokens.md) | Queued | After core layout |
| Upstreams + protocols | [`upstreams-protocols.md`](./upstreams-protocols.md) | Queued | After client tokens |
| Policies + logging | [`policies-logging.md`](./policies-logging.md) | Queued | After upstreams |
| Models discovery | [`models-discovery.md`](./models-discovery.md) | Queued | After policies |
| UI | [`ui.md`](./ui.md) | Queued | After models |

## Current focus — core layout

Split the manager into `core/*.sh` behind the thin `ocproxy.sh` entry.
Hardening is complete; `proxy.mjs` now has mandatory auth, a minimal health
endpoint, a 32 MB body cap, hop-by-hop stripping, idle timeouts, and disconnect
propagation.

## Rules

1. One phase per change; update that phase's status here.
2. Scratch work goes in [`../temp/`](../temp/) (gitignored).
3. On ship, add a receipt to [`../shipped/README.md`](../shipped/README.md)
   and fold durable notes into [`../systems/`](../systems/).
4. Never log secrets. `/health` exposes no state.

## Where detail lives

| Need | Doc |
|------|-----|
| Current focus | this file |
| Durable engineering maps | [`../systems/`](../systems/) |
| Agent rules | [`../agents/rules.md`](../agents/rules.md) |
| Shipped receipts | [`../shipped/README.md`](../shipped/README.md) |
