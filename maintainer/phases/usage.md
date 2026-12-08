# Phase: usage and observability

- Per-client and per-upstream counters: requests, errors by status class,
  input/output tokens (from upstream usage fields when present), latency p50/p95,
  bytes in/out.
- Stored as small daily rollups in `data/usage/YYYY-MM-DD.json`; no message
  content is ever stored.
- Optional per-token quotas: daily request or token budget, reset at a
  configurable hour; exceeding returns `429` with `retry-after`.
- `ocproxy usage [--client N] [--upstream N] [--since 7d] [--json]`.
- `ocproxy status --json` and the dashboard read the same snapshot.
- Prometheus text at `/metrics`, admin-token protected, off by default.
- Request log sampling and retention: `logs prune --older-than 14d`, plus an
  automatic size cap on `data/run`.
