# ocproxy

A local proxy that lets coding agents use several upstream providers through
one port. Client tokens, policies, model catalogs, registered **nodes** (mesh
backends), Tailscale, cloudflared tunnels, and a dashboard share that service.

The built-in OpenCode free lane is optional. When it is enabled, its catalog
lists only the free models.

## Start here

- [Install](./install.md)
- [Configuration](./configuration.md)
- [CLI](./cli.md)
- [Endpoints](./endpoints.md)
- [Dashboard](./dashboard.md)
- [Pairing](./guides/pairing.md)
- [Tokens and policies](./guides/tokens.md)
- [Nodes and mesh](./guides/nodes.md)
- [Playground and auto mesh](./guides/playground.md)
- [Exposure](./guides/exposure.md)
- [Service, reboot, and updates](./guides/service.md)

## Local request path

A client sends its token to `http://127.0.0.1:7410` (OpenAI-compatible
`/v1`, or Anthropic / Google paths). The proxy checks the token (`proxy`
scope), applies that client's upstream list and policies, then forwards—or,
on a **primary** with registered nodes, may hop to a worker backend for the
same model. The dashboard and the admin API use the same port after pairing.

Enrollment for workers is separate: **`nodes rotate`** on the worker mints a
new node-session token (show-once + QR; default 30d), **`nodes enroll`** on the
primary merges by `host_id`. See [Nodes and mesh](./guides/nodes.md).
