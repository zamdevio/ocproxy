# ocproxy

A local proxy that lets coding agents use several upstream providers through
one port. Client tokens, policies, model catalogs, Tailscale, cloudflared
tunnels, and a dashboard share that service.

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
- [Nodes and gateway](./guides/nodes.md)
- [Exposure](./guides/exposure.md)
- [Service, reboot, and updates](./guides/service.md)

## Local request path

A client sends its token to `http://127.0.0.1:7410`. The proxy checks the
token, applies that client's upstream list and policies, then forwards the
request. The dashboard and the admin API use the same port after pairing.
