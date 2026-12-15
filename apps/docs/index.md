---
layout: home

title: ocproxy — local proxy for coding agents
description: Multi-upstream local proxy with client tokens, policies, OpenCode free models, Tailscale, cloudflared tunnels, and a dashboard.

hero:
  name: ocproxy
  text: One port for every upstream
  tagline: Client tokens, several providers, the OpenCode free lane, Tailscale, cloudflared, and a dashboard on your machine.
  image:
    src: /opencode.svg
    alt: ocproxy
  actions:
    - theme: brand
      text: Install
      link: /content/install
    - theme: alt
      text: CLI
      link: /content/cli
    - theme: alt
      text: Dashboard
      link: /content/dashboard

features:
  - title: Several upstreams
    details: Route one client across OpenCode Go, Console, and any OpenAI, Anthropic, or Gemini-compatible provider.
  - title: Tokens you control
    details: Hashed client tokens with scopes, expiry, rotation, and an upstream allowlist for each client.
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
| [Install](/content/install) | Source install, release binaries, and the first commands |
| [CLI](/content/cli) | Commands, human output, and the JSON envelope |
| [Configuration](/content/configuration) | Paths, port, CORS, and session limits |
| [Pairing](/content/guides/pairing) | Single-use links, tunnel rotation, and Tailscale serve |
| [Exposure](/content/guides/exposure) | Local, tailnet, and public tunnel surfaces |
| [Dashboard](/content/dashboard) | Pages, sessions, and recovery when a surface goes offline |
| [Endpoints](/content/endpoints) | Data-plane and dashboard API routes |
