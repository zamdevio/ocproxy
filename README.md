<div align="center">
  <img src="https://theocproxy.pages.dev/opencode.svg" width="72" height="72" alt="ocproxy mark" />

  <h1>ocproxy</h1>

  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
  [![Bun](https://img.shields.io/badge/runtime-Bun-f9f1e1?logo=bun)](https://bun.sh)
  [![TypeScript](https://img.shields.io/badge/lang-TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
  [![pnpm](https://img.shields.io/badge/workspace-pnpm-F69220?logo=pnpm&logoColor=white)](https://pnpm.io/)
  [![React](https://img.shields.io/badge/dashboard-React-61DAFB?logo=react&logoColor=black)](https://react.dev/)
  [![Vite](https://img.shields.io/badge/build-Vite-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
  [![Tailscale](https://img.shields.io/badge/tailnet-Tailscale-242424?logo=tailscale&logoColor=white)](https://tailscale.com/)
  [![cloudflared](https://img.shields.io/badge/tunnel-cloudflared-F38020?logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)
  [![OpenAI](https://img.shields.io/badge/API-OpenAI-412991?logo=openai&logoColor=white)](https://platform.openai.com/docs/api-reference)
  [![Anthropic](https://img.shields.io/badge/API-Anthropic-D4A27F)](https://docs.anthropic.com/)
  [![Gemini](https://img.shields.io/badge/API-Gemini-8E75B2?logo=googlegemini&logoColor=white)](https://ai.google.dev/)

  <p><strong>Multi-provider proxy · provider mesh · API tokens · policies · OpenCode free models · tunnels · dashboard</strong></p>
  <p>
    One local CLI puts coding agents behind hashed API tokens and routes
    them to OpenCode Go, OpenCode Console, or any OpenAI, Anthropic, or
    Gemini-compatible provider. Each token can be limited to chosen providers,
    rate limits, and model rules. Registered worker nodes join the same
    <code>/v1</code> path as mesh backends (catalog merge, cooldown, failover)—no
    separate gateway port. The optional OpenCode free lane lists only the free
    models. Tailscale and cloudflared expose the same port when a phone or
    another machine needs it, and the dashboard shows the traffic.
  </p>
  <p>
    <a href="https://theocproxy.pages.dev/">Docs</a> ·
    <a href="https://github.com/zamdevio/ocproxy">GitHub</a> ·
    <a href="#quick-start">Quick start</a>
  </p>
</div>

## Features

| Area | What you get |
|------|----------------|
| **One port** | Proxy, dashboard, and mesh all on **7410** — OpenAI `/v1`, Anthropic, and Google paths. No separate gateway listen port. |
| **Provider-first mesh** | Registered workers are `/v1` backends. Catalog merges by `(providerType, modelId)`. Local first, then node hops with instance cooldown on 429/5xx and whole-node cooldown on unreachable/auth. |
| **Multi-token node sessions** | `nodes rotate` mints a **new** coexisting worker token (show-once + QR). `nodes enroll` on the primary merges by host fingerprint (`host_id`). Soft caps stay separate from mint. |
| **Sessions (single page)** | Dashboard browser sessions plus a **Node tokens** tab on workers (list / mint / revoke). Sidebar **Nodes** stays inventory + enroll. |
| **Playground auto-mesh** | Completions use a primary API token; the primary picks local or node backends. Optional **Backend pin** (`x-ocproxy-pin-node`) for debug. |
| **Client tokens & policies** | Hashed secrets, expiry, rotation, provider allowlists, rate limits, ordered rules. |
| **OpenCode free lane** | Optional built-in provider that lists only free model ids. |
| **Exposure** | Tailscale serve and cloudflared quick/named tunnels on the same port. |
| **SDK governance** | `@ocproxy/core` uses inventoriable named + namespace barrels; [expgov](https://github.com/zamdevio/expgov) validates the public surface. |

| Surface | URL | Role |
|---------|-----|------|
| Documentation | [theocproxy.pages.dev](https://theocproxy.pages.dev/) | Install, CLI, config, mesh, pairing, exposure |
| GitHub | [github.com/zamdevio/ocproxy](https://github.com/zamdevio/ocproxy) | Source and issues |

## Install

Requires **Bun >= 1.1**. The CLI runs on Linux, macOS, and Windows. Paths
follow each platform: XDG, `~/Library`, or AppData.

```bash
pnpm add -g @zamdevio/ocproxy
```

```bash
ocproxy doctor check
```

From source:

```bash
git clone https://github.com/zamdevio/ocproxy.git ~/Tools/ocproxy
cd ~/Tools/ocproxy
pnpm install
pnpm cli:build
cd apps/cli && pnpm add -g .
ocproxy doctor check
```

Release binaries. The installer checks the tools it needs, reports optional
dependencies, lists any ocproxy install already on the machine, and asks where
to put the binary and the dashboard files when a terminal is available. An
existing install can be replaced. It prints the current and latest versions,
and it adds the install directory to PATH when that directory is missing.
Dashboard files go in the platform data directory.
`--bin-dir` and `--web-dir` choose those directories, and `--yes` keeps the
defaults. A missing release or a network failure prints the reason:

```bash
curl -fsSL https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.sh | bash
```

```bash
curl -fsSL https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.sh | bash -s -- --yes
```

```bash
curl -fsSL https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.sh | bash -s -- --bin-dir ~/.local/bin --web-dir ~/.local/share/ocproxy/web
```

Windows PowerShell. `-BinDir` and `-WebDir` choose the directories, and `-Yes`
keeps the defaults:

```powershell
irm https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.ps1 | iex
```

```powershell
$install = irm https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.ps1
& ([scriptblock]::Create($install)) -Yes
```

```powershell
$install = irm https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.ps1
& ([scriptblock]::Create($install)) -BinDir "$env:LOCALAPPDATA\ocproxy" -WebDir "$env:LOCALAPPDATA\ocproxy\web"
```

If the dashboard files are missing, `ocproxy pair assets` reports that, and
`ocproxy pair assets --install` puts them back.

`ocproxy service enable` starts the service at login. After a reboot the
service otherwise stays stopped until `ocproxy service start`.
`ocproxy upgrade` checks for a newer release and marks the matching install
path as `(recommended)` (binary → `--apply`, package → pnpm / npm / bun).
Package-manager lines pin the exact version (not `@latest`).
`ocproxy upgrade --apply` installs that release, shows download progress on a
TTY, stops and restarts a running service with quiet status lines, refuses
source checkouts (with a git-pull-and-build hint), and on Windows finishes the
binary swap in a hidden helper so no console popups appear.

For development, `pnpm dev` runs the CLI from source, `pnpm cli:build`
rebuilds the dashboard and the CLI bundle, and `pnpm docs:dev` serves the
documentation site.

## Quick start

### Single machine

```bash
ocproxy provider add go --type opencode-go --api-key oc_sk_...
ocproxy token add cursor my-cursor-secret --provider go --protocol openai
ocproxy service start
ocproxy completions auto
```

Point your app at `http://127.0.0.1:7410/v1` and use the API token as
the API key.

`ocproxy token add NAME --providers a,b` limits a token to those providers.
Unknown names are ignored when at least one name is real. The command prints
the available providers and suggests a close match for a typo. If every name
is unknown, the command fails.

`ocproxy provider add NAME --header "Name: value"` stores custom headers.
Repeat `--header` for more than one.

`ocproxy models --refresh` asks each provider for its catalog again. A failed
refresh keeps the last successful list.

### Connecting OpenCode Go and Console

OpenCode Go and the web Console cannot send custom headers, so ocproxy derives
a stable `x-opencode-session` for them automatically (client hint → static
override → content fingerprint). One ID per conversation, prompt-cache friendly,
no client changes. See
[`docs/guides/session-affinity.md`](./docs/guides/session-affinity.md).

### Mesh (primary + worker)

On the **worker** (service already running on 7410):

```bash
ocproxy nodes rotate --url https://worker.example.com:7410 --providers opencode-free
# optional: --expires never for a long-lived service credential
```

On the **primary**:

```bash
ocproxy nodes enroll '<enrollment-json-from-rotate>'
ocproxy nodes probe
```

Clients still call the **primary** `/v1` with a normal proxy token. The primary
hops to enrolled workers when needed. Dashboard **Models** shows the merged
catalog (`via local` / `via node`); **Playground** auto-meshes. Enroll via
**Nodes → Scan/paste**; mint/revoke on the worker under **Sessions → Node
tokens**. See [`docs/guides/nodes.md`](./docs/guides/nodes.md) and
[`docs/guides/playground.md`](./docs/guides/playground.md).

## Service

The service listens on one port. The default is `7410`, unless `port` is set
or `--port` is passed. `--host` and `host` choose the bind address. The
default is `127.0.0.1`.

If the port is busy, start fails and names the process that holds it.
`--yes` stops that holder only when it is ocproxy.

`ocproxy pair start --remote local` keeps the service on loopback.
`--remote tailscale` binds all interfaces. `--remote cloudflared` starts a
quick tunnel. `--remote auto` prefers Tailscale when it is available.

`pair start --tunnel`, `pair rotate --tunnel`, and `pair restart --tunnel`
issue a new quick-tunnel URL and print progress while it comes up.
`pair start --serve`, `pair rotate --serve`, and `pair restart --serve`
point Tailscale serve at the current port.

## Dashboard

`ocproxy pair` prints a single-use pairing link that expires after five
minutes. `pair rotate` mints a fresh link without restarting the service.
`pair logout` revokes dashboard sessions and leaves the proxy running.

The dashboard includes:

- Overview with service controls, traffic, and confirmation before stop or restart
- Request inspector with copy actions and parsed stream views
- Models catalog with refresh, model-id copy, and a side panel
- Playground that lists models for the token in use, including a default token
- API tokens, providers with custom headers, policies, nodes, usage, and logs
- Cloudflared and Tailscale pages for tunnel and serve controls
- Sessions (single page): dashboard browser sessions plus a Node tokens tab on workers
- Models catalog merged across local + node backends; playground auto-mesh with optional pin
- CORS settings, and a recovery screen when the current surface goes offline

Browser callers get CORS headers on the data plane, `/health`, and dashboard
responses. An empty `cors_origins` list allows any origin.
`ocproxy cors list|get|set|add|remove|reset` edits that list.

See [`docs/endpoints.md`](./docs/endpoints.md) for every route, and
[`docs/index.md`](./docs/index.md) for the rest of the guides.

## Disclaimer

OpenCode's free tier is not a supported third-party API. The optional free
lane impersonates the official OpenCode CLI wire fingerprint to reach those
models. It may break on any OpenCode release, may be restricted or revoked
by OpenCode at any time, and using it may not comply with OpenCode's terms.
It is provided as-is, without affiliation with or endorsement by OpenCode.
Prefer OpenCode Go, Console, or a Console API key for supported access.

## Maintainer docs

Contributor notes live in [`maintainer/`](./maintainer/). Start at
[`maintainer/focus.md`](./maintainer/focus.md).
