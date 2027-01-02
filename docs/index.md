# ocproxy

A local proxy that lets coding agents use several providers through
one port. API tokens, policies, model catalogs, registered **nodes** as
provider-first mesh backends on `/v1`, Tailscale, cloudflared tunnels, and a
dashboard share that service. There is no separate gateway listen port.

The built-in OpenCode free lane is optional. When it is enabled, its catalog
lists only the free models.

## Start here

- [Install](./install.md)
- [Quick start](./quick-start.md)
- [Configuration](./configuration.md)
- [CLI](./cli.md)
- [Endpoints](./endpoints.md)
- [Dashboard](./dashboard.md)
- [Pairing](./guides/pairing.md)
- [Providers](./guides/providers.md)
- [Protocol translation](./guides/protocol-translation.md)
- [Connect a client](./guides/clients.md)
- [Tokens and policies](./guides/tokens.md)
- [Session affinity](./guides/session-affinity.md)
- [Nodes and mesh](./guides/nodes.md)
- [Playground and auto mesh](./guides/playground.md)
- [Exposure](./guides/exposure.md)
- [Backup and restore](./guides/backup.md)
- [Service, reboot, and updates](./guides/service.md)

## Local request path

A client sends its token to `http://127.0.0.1:7410` (OpenAI-compatible
`/v1`, or Anthropic / Google paths). The proxy checks the token (`proxy`
scope), applies that client's provider list and policies, then forwards—or,
on a **primary** with registered nodes, may hop to a worker backend for the
same model. The dashboard and the admin API use the same port after pairing.

Enrollment for workers is separate: **`nodes rotate`** on the worker mints a
new node-session token (show-once + QR; default 30d), **`nodes enroll`** on the
primary merges by `host_id` (host fingerprint from `GET /api/node-info`). Soft
caps and usage reset stay separate from mint. See
[Nodes and mesh](./guides/nodes.md).

### Highlights

- Provider-first mesh on `/v1` (catalog merge, cooldown, failover) — no separate gateway listen port
- Protocol translation between OpenAI, Anthropic, and Gemini clients and providers
- Multi-token node sessions; Sessions is one page (dashboard + Node tokens)
- Playground auto-mesh with optional backend pin
