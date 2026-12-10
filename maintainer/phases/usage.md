# Phase: usage and observability

- Per-client and per-upstream counters: requests, errors by status class,
  input/output tokens (from upstream usage fields when present), latency p50/p95,
  bytes in/out.
- Stored as small daily rollups in `data/usage/YYYY-MM-DD.json`; no message
  content is ever stored.
- Optional per-token quotas: daily request or token budget, reset at a
  configurable hour; exceeding returns `429` with `retry-after`.
- `ocproxy usage [--client N] [--upstream N] [--since 7d] [--json]`.
- `ocproxy service status --json` and the dashboard read the same snapshot.
- Prometheus text at `/metrics`, admin-token protected, off by default.
- Log retention is automatic: audit/proxy JSONL rotate at 5 MiB × 3, service
  logs rotate at start, usage day-files are pruned to 14 days.
