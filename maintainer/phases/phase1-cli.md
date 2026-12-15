# Phase 1 — CLI flags, aliases, TTY, local URLs, docs

**Depends on:** [`nodes-gateway.md`](./nodes-gateway.md) (locked).  
**Next:** [`phase2-web.md`](./phase2-web.md).

## Goal

Stop unknown-flag noise on `nodes add`, make `nodes remove` work, improve probe TTY, print local URLs on start/status, and document primary/worker + merge direction.

## Work

### Registry and commands

- [`apps/cli/src/registry.ts`](../../apps/cli/src/registry.ts): declare on `nodes add`: `--token`, `--label`, `--cap`. Declare on `gateway start` (until Phase 5): `--port` default **7412**, `--host`, `--fg`.
- [`apps/cli/src/commands/nodes.ts`](../../apps/cli/src/commands/nodes.ts): alias `remove` → `rm` (same for egress `remove` → `rm`). Stop “planned, not implemented” for `remove`.
- Prefer a thin `nodes set` / `update` that hits the same field-change path as the dashboard PATCH (architecture supersedes remove+add-only). Existing `set` may stay/expand; `remove`/`rm` still required.
- [`apps/cli/src/commands/egress.ts`](../../apps/cli/src/commands/egress.ts): `remove` alias.
- Probe/wake: use `progress()` from [`apps/cli/src/services.ts`](../../apps/cli/src/services.ts) for multi-target waits.
- `service start|status` and `gateway start|status`: always show local URL `http://{host}:{port}`.

### Help and docs

- [`apps/cli/src/help.ts`](../../apps/cli/src/help.ts): `HELP_EXTRAS` for nodes / gateway / egress with real examples.
- Regen snapshots: `UPDATE_SNAPSHOTS=1 bun test src/help.test.ts` under `apps/cli`.
- New [`docs/guides/nodes.md`](../../docs/guides/nodes.md): primary vs worker, Tailscale/CF to worker **7410**, why 7412 exists today, Phase 5 merge to `/gateway`, CLI remove+add vs web edit, token scope.
- Touch [`docs/cli.md`](../../docs/cli.md) as needed.

## Done when

- `ocproxy nodes add NAME URL --token … --label …` → no unknown-flag warnings; help lists flags.
- `ocproxy nodes remove NAME` works.
- `service start` / `gateway start` show local URLs.
- Guide exists and matches locked decisions.
