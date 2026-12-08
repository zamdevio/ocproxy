# Security

- `/health` returns only `{"ok":true}`.
- Startup fails when no client tokens or no upstreams.
- 32 MB default body cap, per-client override (413 on exceed).
- Hop-by-hop headers stripped; idle timeouts; client-disconnect propagation.
- Self-URL and `x-ocproxy-hop` loop detection returns 508.
- Structured logs never contain token values or API keys.
- UI token HttpOnly; `?token=` consumed once then cleared by redirect.
