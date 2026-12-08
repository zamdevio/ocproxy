# Phase: testing

- `bun test` in every package; tests live next to code as `*.test.ts`.
- Data plane gets an in-process fake upstream (SSE, slow, 429, 5xx, huge body)
  so streaming, limits, and cancellation are tested without network.
- Contract tests: every upstream adapter against recorded request/response
  fixtures, no live keys in CI.
- Runtime-port tests: the same suite runs against each adapter bundle.
- CLI tests: golden output for human and `--json` modes, plus help output for
  every command and subcommand generated from the registry.
- Security tests: token compare, expiry, redaction, cookie flags, CSRF, body cap.
- Live smoke plans live in `maintainer/smoke/` and are manual or opt-in.
- Free-lane `selftest` is offline and uses no quota.
