# Focus

**Contributor-only.** User docs live in [`../README.md`](../README.md).

## Active phase

**Plans and docs.** See [`./phases/queue.md`](./phases/queue.md) and
[`./phases/catalog.md`](./phases/catalog.md). No feature code until the plan
set is committed and clean.

## Reference snapshots (disposable)

Legacy snapshots may exist under [`./temp/legacy/opencode-free`](./temp/legacy/opencode-free)
and [`./temp/legacy/ocproxy`](./temp/legacy/ocproxy). They are gitignored and disposable;
delete them once the corresponding phase ships. If they are missing, rely on the behavior
specs in [`./systems/`](./systems/) instead.

## Rules

1. One phase per change; update that phase's status here.
2. Scratch work goes in [`./temp/`](./temp/) (gitignored).
3. On ship, add a receipt to [`./shipped/README.md`](./shipped/README.md)
   and fold durable notes into [`./systems/`](./systems/).
4. Never log secrets. `/health` exposes no state.
5. No `.sh` in the runtime path except `scripts/` installers.
6. pnpm owns the workspace; Bun runs, builds, and tests.
