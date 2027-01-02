# Agent handoff — ocproxy

This file is the live work-state handoff. When there is in-flight work, fill in
the sections below. When the tree is clean and shipped, keep it short and point
to the receipts and queues instead of repeating history.

**Freshness anchor:** `58551c2` (2027-01-02 UTC) — no in-flight work; v0.6.0 is
released and docs are live.

## Where the work stands

No active handoff. v0.6.0 is released (tag `7fe1fcf`, GitHub release with
binaries/installers and emoji section notes, npm `@zamdevio/ocproxy@0.6.0`
published) and `main` is pushed through `58551c2`. The demo pipeline now lives
under `maintainer/demo/` (`setup.sh` / `setup.ps1`, `rebuild.ts --yes --publish`,
uv venv under `.work/.venv`); docs use theme-synced dark/light promo videos.
The old phases checklist is retired (receipt `maintainer/shipped/checklist.md`);
no open bugs (next free ID BUG-075) or phases.

## Work order from here

1. Next release: bump versions, run
   `bun maintainer/demo/scripts/rebuild.ts --yes --publish` before deploying
   docs, push `main`, then tag.
2. Optional GitHub-only polish: upload `apps/docs/public/og.png` as the repo
   social preview if it is not set.

## Session template

- **In flight:** … (branch/worktree, what is half-done, failing test/command)
- **Decisions made:** …
- **Blocked:** …
- **Next move:** …

## Stable references

- Maps: [`README.md`](./README.md), [`phases/README.md`](./phases/README.md),
  [`systems/README.md`](./systems/README.md),
  [`shipped/README.md`](./shipped/README.md). Rules: root `AGENTS.md` and
  [`agents/`](./agents/).
- Primary instance runs on `127.0.0.1:7410` and the cloudflared tunnel is live:
  never kill/stop either; restart only with `ocproxy service restart` after
  `pnpm build`.
- Isolated checks use a throwaway `OCPROXY_HOME`/XDG sandbox on port 7411 and
  delete it afterward.
- Gate: `pnpm exec biome check .`, `pnpm knip`, `pnpm madge:circular`,
  `pnpm expgov`, `pnpm typecheck`, `bun test` in each package dir (its
  `bunfig.toml` preloads a throwaway test home), `pnpm build`,
  `bun scripts/smoke-artifact.ts`.
