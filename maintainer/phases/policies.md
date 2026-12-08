# Phase: policies

Per-client and per-upstream controls, stored in `data/config.json` and editable
from the CLI and dashboard.

## Client token

- `token`: secret value.
- `upstreams`: which providers this token may use.
- `protocol`: `openai | anthropic | google`.
- `rate_limit.requests_per_minute`, `concurrency`.
- `max_body_bytes`.
- `allowed_models`, `denied_models`.
- `expires_at`: always a field. `never` is an explicit option, not a missing
  value. Expired tokens get `401` with a clear reason.
- free-form `preferences`: default model, context limits, compression on/off.

## Advanced rules

A small ordered rule list, first match wins, evaluated after authentication and
before upstream resolution:

```json
{ "match": { "model": "glm-*", "client": "cursor" },
  "action": "allow" | "deny" | "limit",
  "limit": { "rpm": 10, "max_output_tokens": 4096 } }
```

- `model` supports exact and `*` globs.
- A client-wide rate limit still counts the token as one bucket; per-model
  limits are additional.
- Denied rules return `403` with the rule id, never the token.

## Upstream

- `rate_limit.requests_per_minute`, `concurrency`.
- `weight` for node/router preference.

## Precedence

1. Token expiry.
2. Client rate limit.
3. Model allow/deny list.
4. Advanced rules.
5. Upstream rate/concurrency.
