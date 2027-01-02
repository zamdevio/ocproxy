---
layout: home

title: ocproxy — local proxy gateway
description: One Bun binary runs a single-port server that fronts many model providers (OpenAI, Anthropic, and Gemini wire formats, translated on the fly), authenticates clients with named tokens, tracks usage, enforces policies and limits, and can be exposed over Cloudflare tunnels or Tailscale. Ships with a web dashboard served by the same process.

hero:
  name: ocproxy
  text: One port for every provider
  tagline: API tokens, several providers, the OpenCode free lane, protocol translation, Tailscale, cloudflared, and a dashboard on your machine.
  image:
    src: /ocproxy.svg
    alt: ocproxy
  actions:
    - theme: brand
      text: Install
      link: /install
    - theme: alt
      text: Quick start
      link: /quick-start
    - theme: alt
      text: Dashboard
      link: /dashboard

features:
  - title: Several providers
    details: Route one client across OpenCode Go, Console, and any OpenAI-, Anthropic-, or Gemini-compatible provider.
  - title: Protocol translation
    details: OpenAI, Anthropic, and Gemini clients can use providers that speak another wire format, including streams.
  - title: API tokens you control
    details: Hashed secrets with scopes, expiry, rotation, provider allowlists, model rules, and rate limits for each client.
  - title: OpenCode free lane
    details: The built-in free provider lists only free models, and stays optional.
  - title: Tailscale and cloudflared
    details: Pair from a phone over Tailscale serve or a quick tunnel, with a per-surface public access matrix.
  - title: One local port
    details: The data plane, admin API, dashboard, and provider mesh share port 7410 unless you change it.

---

## Demo

<video class="ocproxy-demo" autoplay muted loop playsinline controls preload="metadata" poster="/demo/poster.png" aria-label="ocproxy demo: add a provider, mint a token, send a request from the Playground, inspect it, and view traffic in Overview">
  <source src="/demo/demo.mp4" type="video/mp4" />
  Your browser cannot play this video. <a href="/demo/demo.mp4">Download the ocproxy demo</a>.
</video>

<p class="ocproxy-demo-caption">Add a provider, mint a token, send a request from the Playground, inspect it, and see traffic in Overview.</p>

## Start here

| Page | What it covers |
|------|----------------|
| [Install](/install) | npm, source, release binaries, checksums, and uninstall |
| [Quick start](/quick-start) | From install to a working request |
| [CLI](/cli) | Commands, human output, and the JSON envelope |
| [Configuration](/configuration) | Paths, port, CORS, and session limits |
| [Pairing](/guides/pairing) | Single-use links, tunnel rotation, and Tailscale serve |
| [Exposure](/guides/exposure) | Local, tailnet, and public tunnel surfaces |
| [Dashboard](/dashboard) | Pages, sessions, and recovery when a surface goes offline |
| [Endpoints](/endpoints) | Data-plane and dashboard API routes |

---

## Install

| Platform | Method |
|----------|--------|
| Linux & macOS | `curl -fsSLO https://github.com/zamdevio/ocproxy/releases/latest/download/install.sh`, read it, then `bash install.sh` |
| Windows PowerShell | `Invoke-WebRequest https://github.com/zamdevio/ocproxy/releases/latest/download/install.ps1 -OutFile install.ps1`, read it, then `powershell -ExecutionPolicy Bypass -File .\install.ps1` |
| From source | `pnpm install && pnpm cli:build && cd apps/cli && pnpm add -g . && ocproxy doctor check` |

The release installer checks `SHA256SUMS` before installing. See
[Install](/install) for commands, options, and manual verification.

---

## Connect a client

- **OpenAI SDK, Cursor, Continue**: `http://127.0.0.1:7410/v1` with your API token. ocproxy derives a stable session for OpenCode Go and Console automatically.
- **Anthropic SDK, Claude Code**: `http://127.0.0.1:7410/anthropic` with your API token.
- **Gemini SDK**: `http://127.0.0.1:7410/gemini` with your API token.
- **Tailscale**: `ocproxy pair start --remote tailscale` exposes the same port on the tailnet through Tailscale serve.
- **Cloudflare tunnel**: `ocproxy pair start --remote cloudflared` exposes the same port through the configured tunnel or a quick tunnel.

See [Connect a client](/guides/clients) and [Providers](/guides/providers).

---

## Features

| Feature | Description |
|---------|-------------|
| **One port** | Proxy, dashboard, and mesh all on 7410 — OpenAI `/v1`, Anthropic, and Gemini paths. |
| **Provider-first mesh** | Registered workers are `/v1` backends. Catalog merges by `(providerType, modelId)`. |
| **Multi-token sessions** | `ocproxy nodes rotate` mints a new coexisting worker token. `nodes enroll` merges by host fingerprint. |
| **Sessions** | Dashboard browser sessions plus a Node tokens tab on workers. |
| **Playground auto-mesh** | Completions use a primary API token; optional backend pin for debug. |
| **API tokens and policies** | Hashed secrets, expiry, rotation, provider allowlists, rate limits, ordered rules. |
| **OpenCode free lane** | Built-in provider that lists only free model ids (opt-in, never default). |
| **Exposure** | Tailscale serve and cloudflared quick/named tunnels on the same port, with per-surface access controls. |
| **Trace cap** | `storage.inspector.trace_cap` (default 200; `null` disables count cap; retention window still applies). |
| **Session affinity** | Derived `x-opencode-session` for OpenCode Go/Console (client hint → static override → content fingerprint). |

---

## Surface cheatsheet

| Surface | URL | Role |
|---------|-----|------|
| Documentation | [theocproxy.pages.dev](https://theocproxy.pages.dev/) | Install, CLI, config, mesh, pairing, exposure |
| GitHub | [github.com/zamdevio/ocproxy](https://github.com/zamdevio/ocproxy) | Source, releases, and issues |

---

## Service

The service listens on one port. The default is `7410`, unless `port` is set or `--port` is passed. `--host` and `host` choose the bind address. The default is `127.0.0.1`.

If the port is busy, start fails and names the process that holds it. `--yes` stops that holder only when it is ocproxy.

`ocproxy service enable` starts the service at login. After a reboot the service otherwise stays stopped until `ocproxy service start`.

`ocproxy pair start --remote local` keeps the service on loopback. `--remote tailscale` uses Tailscale serve and keeps the configured bind. `--remote cloudflared` uses the configured tunnel or a quick tunnel. `--remote auto` prefers Tailscale when it is available.

`pair start --tunnel`, `pair rotate --tunnel`, and `pair restart --tunnel` issue a new quick-tunnel URL or use the configured named tunnel.

`pair start --serve`, `pair rotate --serve`, and `pair restart --serve` point Tailscale serve at the current port.

---

## Dashboard

The dashboard includes:

- Overview with service controls, traffic, and confirmation before stop or restart
- Request Inspector with capture controls, timing, headers, bodies, copy actions, and replay
- Models catalog with refresh and merged local and node backends
- Playground with automatic mesh routing and an optional debug backend pin
- API Tokens, Providers, Policies, Nodes, Egress Endpoints, Context, Failover, Usage, and Logs
- Tunnel and Tailscale pages for exposure controls
- Sessions for dashboard logins and worker Node tokens
- Settings with a per-surface public access matrix, retention, and CORS controls
- Pairing for links, QR codes, and the dashboard token
- Backup and restore with password protection and dry-run plans

See the [Dashboard](/dashboard) guide for every page.

---

## Disclaimer

OpenCode's free tier is not a supported third-party API. The optional free lane impersonates the official OpenCode CLI wire fingerprint. It may break on any OpenCode release, may be restricted or revoked by OpenCode at any time, and using it may not comply with OpenCode's terms. It is provided as-is, without affiliation with or endorsement by OpenCode. Prefer OpenCode Go, Console, or a Console API key for supported access.
