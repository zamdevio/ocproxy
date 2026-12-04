# Phases — focus

**Contributor-only.** User docs live in [`../../README.md`](../../README.md).

## Active phase

| Phase | Doc | Status | Gate |
|-------|-----|--------|------|
| Relocation + installer | [`relocation.md`](./relocation.md) | **Shipped** | `2a3960b` → conventional rewrite |
| Hardening | [`hardening.md`](./hardening.md) | **Shipped** | Conventional commit below |
| Core layout | [`core-layout.md`](./core-layout.md) | **Shipped** | Conventional commit below |
| Client tokens | [`client-tokens.md`](./client-tokens.md) | **Shipped** | Conventional commit below |
| Upstreams + protocols | [`upstreams-protocols.md`](./upstreams-protocols.md) | **Shipped** | Conventional commit below |
| Policies + logging | [`policies-logging.md`](./policies-logging.md) | **Shipped** | Conventional commit below |
| Models discovery | [`models-discovery.md`](./models-discovery.md) | **Shipped** | Conventional commit below |
| UI | [`ui.md`](./ui.md) | **Shipped** | Conventional commit below |

## All phases shipped

The full plan is complete, followed by post-phase refinements: shared helpers
in `lib/`, styled CLI output, clean `logs/<run_id>/` folders with separate
cloudflared logs, optional named tunnels, and a dependency-free UI with
token-in-URL login. See `../shipped/README.md` for receipts.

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
