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
git clone https://github.com/zamdevio/ocproxy.git ~/Tools/ocproxy
cd ~/Tools/ocproxy
pnpm install
pnpm cli:build
cd apps/cli && pnpm add -g .
ocproxy doctor
```

Release binaries, once a GitHub release exists:

```bash
curl -fsSL https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.sh | bash
```

Windows PowerShell:

```powershell
irm https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.ps1 | iex
```

The same CLI runs on Linux, macOS, and Windows. Paths follow each platform
(XDG, `~/Library`, or AppData). `ocproxy service enable` starts the service
at login; a machine reboot otherwise leaves it stopped until
`ocproxy service start`. `ocproxy upgrade --apply` installs a newer release
and restarts the service when it was already running.

For development, `pnpm dev` runs the CLI from source and `pnpm cli:build`
rebuilds the web assets and the single-file CLI bundle.

## Quick start

```bash
ocproxy upstream add go --type opencode-go --api-key oc_sk_...
ocproxy token add cursor my-cursor-secret --upstream go --protocol openai
ocproxy service start
ocproxy completions auto      # detect the shell, then install completions and the man page
```

Point your client at `http://127.0.0.1:7410/v1` with the client token as the API key.

`ocproxy token add NAME --upstreams a,b` limits a token to those upstreams.
Unknown names are ignored when at least one name is real; the command prints
the available upstreams and suggests a close match for a typo. If every name
is unknown, the command fails. The dashboard **Create Client** form picks
upstreams from the configured list.

Browser callers get CORS headers on the data plane, `/health`, and dashboard
responses. `cors_origins` defaults to `[]`, which allows any origin.
`OC_PROXY_CORS_ORIGINS` is a comma-separated override. A non-empty list allows
only those origins, plus `*`. Preflight `OPTIONS` returns 204 without a token.

## Dashboard

`ocproxy pair` starts the service and prints a single-use, 5-minute pairing
link (QR included) for local, tailnet and tunnel surfaces; `ocproxy pair
rotate` mints fresh links without a restart, and `ocproxy pair token --new`
prints a dashboard token for `?token=` sign-ins. `ocproxy tunnel rotate`
restarts a quick tunnel and prints the new `*.trycloudflare.com` URL after
the hostname resolves. `pair start --tunnel`, `pair rotate --tunnel`, and
`pair url --tunnel` do the same rotation before printing. A stopped
cloudflared process does not keep showing the previous quick-tunnel URL.
Named tunnels keep their hostname, so `tunnel rotate` refuses them until
`ocproxy tunnel clear`. The dashboard ships:

- an **Overview** with KPI cards and hand-rolled SVG charts,
- a **request inspector** (timing waterfall, request/response headers, body
  previews, image/video captures with download, one-click replay to the
  upstream) fed live over Server-Sent Events,
- a **models catalog** normalized per provider (pricing, context,
  capabilities) with search and detail dialogs,
- editable **egress allowlist** and **failover** config (the data plane reads
  the failover file live and walks same-type upstreams on 429/5xx/network
  errors), plus a streaming **Playground** and live **logs**.

See [`docs/endpoints.md`](./docs/endpoints.md) for every route.

## Layout

See [`maintainer/agents/tree.md`](./maintainer/agents/tree.md).

## Maintainer docs

Contributor-only docs live in [`maintainer/`](./maintainer/). Start at
[`maintainer/focus.md`](./maintainer/focus.md).
