# Agent handoff — ocproxy

This file is the live work-state handoff. When there is in-flight work, fill in
the sections below. When the tree is clean and shipped, keep it short and point
to the receipts and queues instead of repeating history.

**Freshness anchor:** `10b9d87` (2027-01-02 UTC) — no in-flight work; v0.6.0 is
prepared locally.

## Where the work stands

No active handoff. v0.6.0 is prepared on `main` (8 local commits ahead of
`origin/main`, not pushed): versions are 0.6.0, `scripts/release/note.txt` is written, and the
gate is green (945 tests plus biome, knip, madge, expgov,
typecheck, docs build, build, smoke artifact, publish check). The checklist is
closed (`maintainer/shipped/checklist.md`); no open bugs (next free ID BUG-075)
or phases.

## Work order from here

1. Verify npm registry propagation (`npm view @zamdevio/ocproxy@0.6.0`).
2. Optional GitHub-only polish: upload `apps/docs/public/og.png` as the repo
   social preview if it is not set.
3. Next release: bump versions, write release notes, push `main`, then tag.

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
