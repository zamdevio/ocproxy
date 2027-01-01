---
layout: home

title: ocproxy — local proxy gateway
description: One Bun binary runs a single-port server that fronts many model providers (OpenAI, Anthropic, Gemini wire formats, translated on the fly), authenticates clients with named tokens, tracks usage, enforces policies/limits, and can be exposed over Cloudflare tunnels or Tailscale. Ships with a web dashboard served by the same process.

hero:
  name: ocproxy
  text: One port for every provider
  tagline: Client tokens, several providers, the OpenCode free lane, Tailscale, cloudflared, and a dashboard on your machine.
  image:
    src: /opencode.svg
    alt: ocproxy
  actions:
    - theme: brand
      text: Install
      link: /install
    - theme: alt
      text: CLI
    - theme: alt
      text: Dashboard
      link: /dashboard

features:
  - title: Several providers
    details: Route one client across OpenCode Go, Console, and any OpenAI, Anthropic, or Gemini-compatible provider.
  - title: Tokens you control
    details: Hashed API tokens with scopes, expiry, rotation, and a provider allowlist for each client.
  - title: OpenCode free lane
    details: The built-in free provider lists only the free models, and stays optional.
  - title: Tailscale and cloudflared
    details: Pair from a phone over Tailscale serve or a quick tunnel, with progress while the tunnel comes up.
  - title: Dashboard sessions
    details: Inspect requests, try a model, and manage active sessions with a limit you choose.
  - title: One local port
    details: The data plane, admin API, and dashboard share port 7410 unless you change it.

---

## Start here

| Page | What it covers |
|------|----------------|
| [Install](/install) | Source install, release binaries, and the first commands |
| [CLI](/cli) | Commands, human output, and the JSON envelope |
| [Configuration](/configuration) | Paths, port, CORS, and session limits |
| [Pairing](/guides/pairing) | Single-use links, tunnel rotation, and Tailscale serve |
| [Exposure](/guides/exposure) | Local, tailnet, and public tunnel surfaces |
| [Dashboard](/dashboard) | Pages, sessions, and recovery when a surface goes offline |
| [Endpoints](/endpoints) | Data-plane and dashboard API routes |

---

## Demo

The quickest way to see ocproxy in action:

```bash
# 1. Seed a temporary ocproxy home
OCPROXY_HOME=/tmp/ocproxy-demo-$(date +%s) bun scripts/demo/seed.ts

# 2. Start the server
bun packages/proxy/src/index.ts

# 3. Send a test request
curl -s http://127.0.0.1:7410/v1/models

# 4. Open the dashboard
open http://127.0.0.1:7410
```

---

## Install

| Platform | Method |
|----------|--------|
| Linux & macOS | `curl -fsSL https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.sh -o install.sh && less install.sh && bash install.sh` |
| Windows PowerShell | `Invoke-WebRequest https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.ps1 -OutFile install.ps1 && notepad install.ps1 && powershell -ExecutionPolicy Bypass -File .\install.ps1` |
| From source | `pnpm install && pnpm cli:build && cd apps/cli && pnpm add -g . && ocproxy doctor` |

---

## Connect a client

- **OpenCode Go / Console**: Point at `http://127.0.0.1:7410/v1` with your token — the proxy derives a stable `x-opencode-session` header for per-conversation routing and prompt-cache affinity.
- **Cursor, Claude Code, OpenAI SDK, Gemini SDK**: Use a proxy token with the OpenAI-compatible `/v1` endpoints.
- **Tailscale**: `ocproxy pair start --remote tailscale` — exposes the same port on the tailnet.
- **Cloudflare tunnel**: `ocproxy pair start --remote cloudflared` — exposes the same port via a quick tunnel.

---

## Features

| Feature | Description |
|---------|-------------|
| **One port** | Proxy, dashboard, and mesh all on 7410 — OpenAI `/v1`, Anthropic, and Gemini paths. |
| **Provider-first mesh** | Registered workers are `/v1` backends. Catalog merges by `(providerType, modelId)`. |
| **Multi-token sessions** | `ocproxy nodes rotate` mints a new coexisting worker token. `nodes enroll` merges by host fingerprint. |
| **Sessions** | Dashboard browser sessions plus Node tokens tab on workers. |
| **Playground auto-mesh** | Completions use a primary API token; optional backend pin for debug. |
| **Client tokens & policies** | Hashed secrets, expiry, rotation, provider allowlists, rate limits, ordered rules. |
| **OpenCode free lane** | Built-in provider that lists only free model ids (opt-in, never default). |
| **Exposure** | Tailscale serve and cloudflared quick/named tunnels on the same port. |
| **Trace cap** | `storage.inspector.trace_cap` (default 200; `null` disables count cap; retention window still applies). |
| **Session affinity** | Derived `x-opencode-session` for OpenCode Go/Console (3-tier resolution: client hint → static override → content fingerprint; bounded LRU TTL map). |

---

## Surface cheatsheet

| Surface | URL | Role |
|---------|-----|------|
| Documentation | [theocproxy.pages.dev](https://theocproxy.pages.dev/) | Install, CLI, config, mesh, pairing, exposure |
| GitHub | [github.com/zamdevio/ocproxy](https://github.com/zamdevio/ocproxy) | Source and issues |

---

## Service

The service listens on one port. The default is `7410`, unless `port` is set or `--port` is passed. `--host` and `host` choose the bind address. The default is `127.0.0.1`.

If the port is busy, start fails and names the process that holds it. `--yes` stops that holder only when it is ocproxy.

`ocproxy service enable` starts the service at login. After a reboot the service otherwise stays stopped until `ocproxy service start`.

`ocproxy pair start --remote local` keeps the service on loopback. `--remote tailscale` binds all interfaces. `--remote cloudflared` starts a quick tunnel. `--remote auto` prefers Tailscale when it is available.

`pair start --tunnel`, `pair rotate --tunnel`, and `pair restart --tunnel` issue a new quick-tunnel URL.

`pair start --serve`, `pair rotate --serve`, and `pair restart --serve` point Tailscale serve at the current port.

---

## Dashboard

The dashboard includes:

- Overview with service controls, traffic, and confirmation before stop or restart
- Request inspector with copy actions and parsed stream views
- Models catalog with refresh, model-id copy, and a side panel
- Playground that lists models for the token in use, including a default token
- API tokens, providers with custom headers, policies, nodes, usage, and logs
- Cloudflared and Tailscale pages for tunnel and serve controls
- Sessions: dashboard browser sessions plus Node tokens tab on workers
- Models catalog merged across local + node backends; playground auto-mesh with optional pin
- CORS settings, and a recovery screen when the current surface goes offline

Browser callers get CORS headers on the data plane, `/health`, and dashboard responses. An empty `cors_origins` list allows any origin.

`ocproxy cors list|get|set|add|remove|reset` edits that list.

See [`/endpoints`](/endpoints) for every route.

---

## Disclaimer

OpenCode's free tier is not a supported third-party API. The optional free lane impersonates the official OpenCode CLI wire fingerprint. It may break on any OpenCode release, may be restricted or revoked by OpenCode at any time, and using it may not comply with OpenCode's terms. It is provided as-is, without affiliation with or endorsement by OpenCode. Prefer OpenCode Go, Console, or a Console API key for supported access.
