# Security

- `/health` returns only `{"ok":true}`.
- Startup fails when no client tokens or no upstreams.
- 32 MB default body cap, per-client override (413 on exceed).
- Hop-by-hop headers stripped; idle timeouts; client-disconnect propagation.
- Self-URL and `x-ocproxy-hop` loop detection returns 508.
- Structured logs never contain token values or API keys.
- UI token HttpOnly; `?token=` consumed once then cleared by redirect.

## CORS

- Empty `cors_origins` allows any browser origin. That is the local-first default.
- A public tunnel should set an explicit origin list when the caller origins are known.
- Cross-origin responses do not set `Access-Control-Allow-Credentials`. Client
  tokens travel in `Authorization`.
- Preflight does not require a client token. The actual request still does.
