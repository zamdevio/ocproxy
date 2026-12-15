# Phase 3 — Sessions CLI

**Depends on:** Phase 1 (registry/help patterns). Can parallelize with Phase 2 if needed.  
**Next:** [`phase4-seo.md`](./phase4-seo.md).

## Goal

CLI full control over **dashboard auth sessions** (same model as the web Sessions page).

## Commands

| Command | Behavior |
|---------|----------|
| `ocproxy sessions list` | Table: publicId, label, created, seen, requests |
| `ocproxy sessions revoke all` | Revoke every session (same as `pair logout`) |
| `ocproxy sessions revoke <id>` | Revoke one public id |

- Keep `pair logout` as alias of revoke-all.
- Optional: `sessions limit <n>` only if it stays one thin leaf matching the existing web/API presets — do not invent a large sessions CLI surface.

## Implementation

- New [`apps/cli/src/commands/sessions.ts`](../../apps/cli/src/commands/sessions.ts) calling existing session APIs in [`apps/cli/src/commands/ui.ts`](../../apps/cli/src/commands/ui.ts) (list / delete / revoke-all; loopback rules for revoke-all as today).
- Register group in [`apps/cli/src/registry.ts`](../../apps/cli/src/registry.ts); help extras + snapshots; short note in [`docs/cli.md`](../../docs/cli.md).

## Done when

- `sessions list` / `sessions revoke all` / `sessions revoke <id>` work against a running proxy with dashboard sessions.
- These are **not** proxy request traces / inspector sessions.
