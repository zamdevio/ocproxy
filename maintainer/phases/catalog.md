# Catalog

Product spine: a local proxy that exposes OpenAI / Anthropic / Gemini
compatible endpoints backed by configurable upstreams (OpenCode Go, Console,
free-tier lane), with per-client tokens and policies, context management,
structured logs, exposure (cloudflared or tailscale), node pooling, and a
dashboard.

## Parallelism

- `packages/core` first (runtime ports); everything depends on it.
- Upstream adapters are independent of each other.
- Reachability providers live in `packages/core/src/expose`.
- `apps/web` depends only on the HTTP API, not on internals.
- `apps/cli` composes core + proxy + expose.

## Dependency order

```
core (runtime ports) → proxy (data plane) → policies → upstream adapters
  → free lane → context (optional)
core → expose (cloudflared, tailscale)
proxy + core → cli → web
all → ci → publish
```
