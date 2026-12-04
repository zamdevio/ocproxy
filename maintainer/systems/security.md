# Security

- `/health` returns only `{"ok":true}` — no session ID, no port.
- Startup fails if no client token exists; quick tunnels are public.
- Never log tokens, API keys, session IDs, or request bodies.
- Strip all hop-by-hop headers before forwarding.
- Enforce body-size limit, idle timeouts, and client-disconnect propagation.
- Loop detection: self-URL check + `x-ocproxy-hop` chain with instance IDs.
- Cloudflared logs are split from proxy logs.
