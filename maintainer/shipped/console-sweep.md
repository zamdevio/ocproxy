# Shipped — Console route & page sweep

**Shipped 2026-12-31 (commit `ce348e0`).** Systematic pass over every dashboard
route and console page: verify intended behavior against the real
frontend↔CLI contract, fix mismatches, improve what the sweep surfaces.
Landed predecessors' receipts: dashboard-cache, console-compact,
console-tables, console-layout.

- `apps/cli/src/api/sweep.routes.test.ts`: 20 dispatch-level contract tests
  through `createUnifiedHandler` (real temp config, signed-in session, CSRF),
  110 assertions, all green in ~0.8 s.
- Corrections over the draft table are recorded above; the pages already read
  the real shapes (the drafts were stale, not the code).
- Gates at commit `ce348e0`: biome clean, knip clean, madge no circles,
  typecheck x4 clean, 479 CLI tests (incl. the new 20), web build clean,
  smoke-artifact 14/14.
- Manual smoke deferred to the release pass (drive tunnel/inspector actions on a
  live sandbox), since the dispatch contract is already asserted here.
