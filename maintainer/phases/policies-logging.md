# Policies and logging

**Status:** shipped

## Goal
Add per-client/per-upstream controls and structured separated logs.

## Scope
- Per-client rpm/burst, allowed models/upstreams, max body
- Per-upstream global rpm/concurrency
- `429` with `Retry-After`
- JSONL access log plus per-client/per-upstream files
- Split cloudflared log; redaction guaranteed

## Acceptance
- Rate limit triggers 429
- Denied model returns 403
- Logs contain no secrets
