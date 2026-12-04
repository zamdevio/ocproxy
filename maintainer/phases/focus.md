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
| Policies + logging | [`policies-logging.md`](./policies-logging.md) | **Active** | This phase |
| Models discovery | [`models-discovery.md`](./models-discovery.md) | Queued | After policies |
| UI | [`ui.md`](./ui.md) | Queued | After models |

## Current focus — policies and logging

Upstreams and native protocol pass-through are live, with self-URL and
`x-ocproxy-hop` loop detection. Next: rate limits, allowlists, and structured
per-client/per-upstream logs.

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
