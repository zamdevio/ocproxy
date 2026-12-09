<div align="center">
  <img src="./assets/opencode.svg" width="72" height="72" alt="ocproxy mark" />

  <h1>ocproxy</h1>

  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
  [![Bun](https://img.shields.io/badge/runtime-Bun-f9f1e1?logo=bun)](https://bun.sh)
  [![TypeScript](https://img.shields.io/badge/lang-TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

  <p><strong>Local proxy · client tokens · upstreams · policies · models · tunnels · dashboard</strong></p>
  <p>
    A local proxy that lets Cursor and other coding agents use OpenCode Go, OpenCode Console,
    or any OpenAI / Anthropic / Gemini-compatible upstream — with per-client tokens, rate
    limits, structured logs, tunnels, and a dashboard. Also includes an optional,
    second-class lane for OpenCode's free-tier models.
  </p>
</div>

## Tech stack

| Layer | Tech |
|-------|------|
| Runtime | [Bun](https://bun.sh) (CLI and proxy) |
| Language | TypeScript, strict |
| Workspace | pnpm |
| Proxy | Fetch API data plane, Bun.serve / node:http ports |
| Dashboard | Vite + React + TypeScript |
| Exposure | cloudflared tunnels, Tailscale |
| Quality | Biome, knip, madge, expgov, bun test |
| CI | GitHub Actions on Ubuntu, macOS and Windows |

---

## Disclaimer

OpenCode's free tier is not a supported third-party API. The optional free-tier lane in
this project impersonates the official OpenCode CLI wire fingerprint to reach those models.
It may break on any OpenCode release, may be restricted or revoked by OpenCode at any
time, and using it may not comply with OpenCode's terms. It is provided as-is, without
affiliation with or endorsement by OpenCode. Prefer OpenCode Go / Console / a Console API
key for supported, stable access.

## Install

Requires **Bun >= 1.1**. The CLI is Bun-only; the packages under `packages/*`
are runtime-agnostic and can be reused from another runtime.

```bash
git clone <your-fork> ~/Tools/ocproxy
cd ~/Tools/ocproxy
pnpm install
pnpm cli:build
cd apps/cli && pnpm add -g .
ocproxy doctor
```

For development, `pnpm dev` runs the CLI from source and `pnpm cli:build`
rebuilds the web assets and the single-file CLI bundle.

## Quick start

```bash
ocproxy upstream add go --type opencode-go --api-key oc_sk_...
ocproxy token add cursor my-cursor-secret --upstream go --protocol openai
ocproxy service start
```

Point your client at `http://127.0.0.1:7410/v1` with the client token as the API key.

## Layout

See [`maintainer/agents/tree.md`](./maintainer/agents/tree.md).

## Maintainer docs

Contributor-only docs live in [`maintainer/`](./maintainer/). Start at
[`maintainer/focus.md`](./maintainer/focus.md).
