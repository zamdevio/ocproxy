# Upstream adapters, usage, egress, config import/edit

- `packages/proxy/src/upstreams`: one adapter per type with `buildUrl`,
  `applyAuth`, `modelsUrl`, `modelsHeaders`; shared helpers for protocol prefix
  stripping and `/v1` de-duplication. The handler is adapter-driven now.
- `opencode-free` adapter: identity headers, UA, org/project, minted
  `ses_` ids with the timestamp prefix, b3/traceparent.
- Usage: append-only JSONL per day in the state dir, aggregated by
  `ocproxy usage [--since] [--json]`; the proxy records every upstream request.
- Egress: `ocproxy egress list|add|rm|reset|probe`, and the proxy rotates
  egresses least-recently-used with cooldown on 429 (Bun proxy fetch; Node
  reports the port as unavailable).
- Config: human table for `config list`, `config import FILE [--merge] [--dry-run]`,
  and `config edit` through `$EDITOR` with validation.
