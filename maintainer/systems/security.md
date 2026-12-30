# Security

- `/health` returns only `{"ok":true}`.
- Startup fails when no client tokens or no upstreams.
- 32 MB default body cap, per-client override (413 on exceed).
- Hop-by-hop headers stripped; idle timeouts; client-disconnect propagation.
- Self-URL and `x-ocproxy-hop` loop detection returns 508.
- Structured logs never contain token values or API keys.
- UI token HttpOnly; `?token=` consumed once then cleared by redirect.
- Dashboard export and node listings never return secrets or node tokens.
- Session cookies are `Secure` on HTTPS surfaces. `x-forwarded-proto` is trusted only from a loopback peer.
- `pair logout` revokes dashboard sessions and leaves the service running.
- Dashboard sessions are stored by cookie hash. See [`sessions.md`](./sessions.md).
- Theme cookies `theme` and `theme_resolved` are read before paint (`light`|`dark` only; legacy `system` migrates once). They are not credentials.
- `config.json` and `secrets.json` must not be group- or world-readable on macOS and Linux.

## CORS

- Empty `cors_origins` allows any browser origin. That is the local-first default.
- A public tunnel should set an explicit origin list when the caller origins are known.
- Cross-origin responses do not set `Access-Control-Allow-Credentials`. Client
  tokens travel in `Authorization`.
- Preflight does not require a client token. The actual request still does.
- Preflight allows `x-goog-api-key`, `anthropic-version`, and `anthropic-beta`.
  Responses expose `x-ocproxy-reason`. One helper in `packages/core` builds these headers.
