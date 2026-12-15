# Rules

- No `.sh` in runtime path except `scripts/` installers.
- All runtime code is TS under Bun.
- One owner per concept. The layout is in [`architecture.md`](./architecture.md).
- Never log secrets.
- `/health` exposes no state.
- Body cap enforced before upstream (default 32 MB, per-client override).
