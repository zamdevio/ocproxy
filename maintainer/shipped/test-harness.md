# Test harness + help snapshots (P5, 2026-12-10)

- `packages/proxy/src/integration.test.ts`: a real Bun HTTP fake upstream on a
  random port, exercising the handler's actual fetch path. Covers streaming,
  429 passthrough, token expiry, body cap, loop guard, context trimming, egress
  failover and gateway node failover (with the pool record persisted).
- `apps/cli/src/help.test.ts`: walks the registry and pins one help rendering
  per visible command path (113 snapshots in `src/__snapshots__/help`) plus a
  coverage check. This is the guardrail for command-tree changes; regenerate
  with `UPDATE_SNAPSHOTS=1 bun test src/help.test.ts`.
