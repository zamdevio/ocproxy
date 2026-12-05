<div align="center">
  <img src="./assets/ocproxy.svg" width="72" height="72" alt="ocproxy mark" />

  <h1>ocproxy</h1>

  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
  [![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
  [![Bash](https://img.shields.io/badge/shell-Bash-89E051?logo=gnu-bash&logoColor=white)](https://www.gnu.org/software/bash/)
  [![Cloudflared](https://img.shields.io/badge/tunnel-cloudflared-184FA4?logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)
  [![UI](https://img.shields.io/badge/UI-React%20%2B%20Vite-61DAFB?logo=react&logoColor=white)](./ui/)

  <p><strong>Proxy · clients · upstreams · policies · models · UI</strong></p>
  <p>
    A tiny routing proxy that lets Cursor and other coding agents use OpenCode Go,
    OpenCode Console, or any OpenAI / Anthropic / Gemini-compatible upstream —
    with per-client tokens, rate limits, structured logs, and a dependency-free dashboard.
  </p>
  <p>
    <a href="#install">Install</a> ·
    <a href="#quick-start">Quick start</a> ·
    <a href="#commands">Commands</a> ·
    <a href="#configuration">Configuration</a> ·
    <a href="#repository-layout">Layout</a> ·
    <a href="#maintainer-docs">Maintainer docs</a>
  </p>
</div>

---

The upstream API key never leaves this machine. Clients authenticate with their own
named token; the proxy rewrites auth, injects the OpenCode Go session header, normalizes
empty message content from agent tool loops, and forwards natively in the client's API family.

| Surface | Path | Role |
|---------|------|------|
| **CLI** | [`ocproxy.sh`](./ocproxy.sh) | Start/stop, tokens, upstreams, policies, models, UI |
| **Proxy** | [`proxy.mjs`](./proxy.mjs) | HTTP data plane: auth, rewrite, limits, logging |
| **UI** | [`ui/`](./ui/) | Vanilla HTML/CSS/JS dashboard with a small secure server |
| **Completions** | [`completions/`](./completions/) | Bash, zsh, and fish completions |
| **Model guide** | [`models.md`](./models.md) | Curated OpenCode Go caps, max output, privacy flags |
| **Maintainer** | [`maintainer/`](./maintainer/) | Phase plans, engineering maps, agent rules |

## Install

Requires **Node.js >= 18**, **python3**, and **cloudflared**.

```bash
git clone <your-fork> ~/Tools/ocproxy
cd ~/Tools/ocproxy

./install.sh                 # symlink ocproxy into PATH + shell completions
./install.sh --uninstall     # remove symlink, completions, and rc snippets
./install.sh --no-completion # command only

ocproxy deps check
ocproxy deps install         # global cloudflared: npm -> pnpm -> brew -> manual hint
```

`install.sh` detects the active shell from `$SHELL`, copies the tracked files in
[`completions/`](./completions/) into the user-level completion directories, and edits
`.bashrc` / `.zshrc` only inside a guarded block. Fish completions are copied directly.

## Quick start

```bash
ocproxy upstream add go --type opencode-go --api-key oc_sk_...
ocproxy token add cursor my-cursor-secret --upstream go --protocol openai

ocproxy start --log-level info
```

Point Cursor at the printed base URL:

```text
OpenAI API Key   = my-cursor-secret
OpenAI Base URL  = https://<tunnel>.trycloudflare.com/openai/v1
```

Running `ocproxy start` again does not fail — it prints `ocproxy status` and returns success.
Logs live in `logs/<run_id>/` with `proxy.log`, `cloudflared.log`, `proxy.jsonl`, and
per-client / per-upstream files.

## Commands

```text
ocproxy start [--log-level LEVEL] [--port N] [--no-cloudflared]
              [--install-deps] [--tunnel NAME] [--hostname URL]
              [--client NAME] [--upstream NAME]
ocproxy stop
ocproxy restart [start options]
ocproxy status

ocproxy logs [--follow] [--client NAME] [--upstream NAME] [--json]
             [--cloudflared] [run-id]
ocproxy logs delete [--run N] [--file F] [--client N] [--upstream N]
                    [--all] [--truncate] [--yes]

ocproxy token add|list|get|remove|rename|update NAME [VALUE]
              [--upstream N] [--upstream M] [--protocol P] [--reveal]
ocproxy token set ui <value>          # or: ocproxy ui token set <value>

ocproxy upstream list|add|set|remove|default
ocproxy policy client NAME [--rpm N] [--allow m,m] [--deny m,m] [--max-body N]
ocproxy policy upstream NAME [--rpm N] [--concurrency N]

ocproxy tunnel list|use|create|set|clear|status|get|login|check|dns|route
ocproxy models [--upstream NAME] [--client NAME] [--json] [--refresh]

ocproxy ui [--port 8787] | status | stop
ocproxy ui token set|get|remove [VALUE]

ocproxy deps check|install      (alias: ocproxy doctor)
```

Legacy `token set opencode|session|cursor` still works and migrates into the `go`
upstream / `cursor` client. `token set ui` sets the dashboard token.

## Configuration

`config.json` is `chmod 600` and gitignored. It is written through a lock so the CLI and
UI never race.

```json
{
  "upstreams": {
    "go": {
      "type": "opencode-go",
      "base_url": "https://opencode.ai/inference/go",
      "api_key": "oc_sk_...",
      "session": "ses_...",
      "requires_session": true
    }
  },
  "clients": {
    "cursor": {
      "token": "my-cursor-secret",
      "upstream": "go",
      "protocol": "openai",
      "rate_limit": { "requests_per_minute": 60 },
      "allowed_models": ["beam-contributor", "glm-5.3"]
    }
  },
  "defaults": { "upstream": "go", "protocol": "openai", "log_level": "info" },
  "ui": { "token": "ui_..." },
  "cloudflared": { "tunnel": "my-tunnel", "hostname": "https://proxy.example.com" }
}
```

### Upstream types

| Type | Base URL | Notes |
|------|----------|-------|
| `opencode-go` | `https://opencode.ai/inference/go` | Go / Go Plus / Go Teams |
| `opencode-console` | `https://opencode.ai/inference` | Pay-as-you-go credits |
| `openai` | `https://api.openai.com/v1` | Native |
| `anthropic` | `https://api.anthropic.com/v1` | Native Messages |
| `google` | `https://generativelanguage.googleapis.com/v1beta` | Native Gemini |
| `openai-compatible` | user-supplied `--base-url` | Catch-all |

OpenCode free-tier models are client-gated (`403` outside OpenCode) and are **not** a
third-party fallback. See [`models.md`](./models.md) for Go caps, max output tokens,
ZDR / TRAINS / Global flags, and budgeting rules.

### Multi-upstream model routing

A client can select **more than one upstream**:

```bash
ocproxy token add general my-secret --upstream go --upstream venice
```

Routing rules:

1. `model: "venice:gemini-4-carbon"` forces the `venice` upstream and strips the prefix.
2. `model: "venice-claude-sonnet-5-5"` or `venice/claude-sonnet-5-5` is treated as a
   provider alias: the `venice-` / `venice/` prefix is stripped before matching.
3. Otherwise the proxy checks each configured upstream’s model catalog in order and
   uses the **first upstream that has that model ID**.
4. If no upstream has it, the request returns `400` with the list of upstreams and a
   reminder to use `<upstream>:<model>`.
5. Requests without a model (for example `GET /v1/models`) go to the first upstream.

Model catalogs are cached for 6 hours in `cache/models/`. Logs include
`client=... upstream=... model=...`, and the UI client form uses a multi-select
with the same explanation.

### Tunnels

Quick tunnels are the default and get a random `*.trycloudflare.com` URL. You **cannot
choose** that random name, and Cloudflare does not offer custom `trycloudflare.com`
subdomains. A stable custom URL requires a named tunnel plus a hostname in a domain
managed by the Cloudflare account that `cloudflared` is logged into.

```bash
ocproxy tunnel login                       # browser login; writes ~/.cloudflared/cert.pem
ocproxy tunnel check                       # verify cert, list tunnels, inspect configured one
ocproxy tunnel list                        # show tunnels in this account
ocproxy tunnel dns                         # check hostname CNAME vs tunnel ID
ocproxy tunnel use oc-proxy --hostname https://oc.example.com
ocproxy tunnel route                       # create the proxied CNAME DNS record
ocproxy start
ocproxy start --tunnel other --hostname https://other.example.com  # one-run override
ocproxy tunnel clear                       # back to quick tunnels
```

`ocproxy tunnel use NAME` creates the tunnel automatically if it does not exist in the
account (`--no-create` disables that). On a new machine, named-tunnel credentials
(`~/.cloudflared/<id>.json`) are not present, so `ocproxy` also detects that and
creates a replacement tunnel with a short suffix, then rewrites the DNS route on
start. No manual copying of credentials is needed. To keep the exact same tunnel on
two machines, copy the credentials JSON yourself. `ocproxy start` refuses to launch a
configured named tunnel when `cloudflared` is not logged in, and prints the recovery
commands.

Cloudflare **error 1033** on the hostname means the DNS record points to a tunnel that
is not currently connected, or the CNAME is wrong. Check both with:

```bash
ocproxy tunnel check
ocproxy tunnel dns
ocproxy status        # cloudflared must show RUNNING
```

`ocproxy` writes a fresh `run/cloudflared.yml` on every named-tunnel start with the
correct tunnel ID, credentials file, hostname, and current proxy port. This provides
the ingress rule that cloudflared needs — without it cloudflared logs
`No ingress rules were defined` and returns HTTP 503.

Onboarding is intentionally short:

```bash
ocproxy deps install
ocproxy upstream add go --type opencode-go --api-key oc_sk_...
ocproxy token add cursor my-secret --upstream go
ocproxy tunnel login
ocproxy tunnel use my-tunnel --hostname https://oc.example.com
ocproxy start
```

`use` creates the tunnel if missing, `start` generates the config and fixes/verifies
the DNS route automatically. Manual steps are only needed if the hostname is in a
different Cloudflare account or the zone is not on the logged-in account.
DNS is **not** created automatically by `cloudflared tunnel run` — use
`ocproxy tunnel route`, or create a proxied `CNAME` to `<tunnel-id>.cfargotunnel.com`
yourself.

## UI

```bash
ocproxy ui                 # unique port, background, shell returns immediately
ocproxy ui --port 8787     # pin a port
ocproxy ui status | stop | restart
ocproxy ui token set|get|remove [VALUE]
```

- Binds to `127.0.0.1` by default; picks a free port unless `--port` is given.
- On first run a UI token is generated automatically.
- Open the printed `?token=...` URL once: the server verifies it, sets an HttpOnly
  cookie, and redirects to `/` so the token leaves the address bar.
- Generated and user-set UI tokens always get the `ui_` prefix (`ocproxy token set ui ...`
  or `ocproxy ui token set ...`).
- Real URL routes (`/overview`, `/clients`, `/upstreams`, `/policies`, `/tunnel`,
  `/logs`, `/models`, `/settings`) so reload and browser back/forward keep the page.
- Smooth dark/light theme toggle, persisted in localStorage.
- Full CRUD from the browser for clients and upstreams (create, edit, delete with
  confirmation), policies, tunnel create/use/list/route/login/check, UI token, and
  start / stop / restart of the proxy.
- Logs panel filters by run, file, client, and upstream, with **clear/delete**
  actions that ask for confirmation.
- Live model catalog with cache refresh.
- Built with **React + Vite**. On first run `ocproxy ui` automatically runs
  `npm install` (or `pnpm install`) and `npm run build` inside `ui/`. The output is
  `ui/dist/`, which the secure Node server serves. `ui/node_modules/` and
  `ui/dist/` are gitignored. Frontend source lives in `ui/src/`; the server stays
  small and dependency-free (`server.mjs`, `auth.mjs`, `api.mjs`).

## Security

- `/health` returns only `{"ok":true}`.
- Startup fails when there are no client tokens or no upstreams.
- 32 MB default body cap, per-client override.
- Hop-by-hop headers stripped; idle timeouts; client-disconnect propagation.
- Self-URL and `x-ocproxy-hop` loop detection returns `508`.
- Structured logs never contain token values or API keys.
- UI token is HttpOnly; `?token=` is consumed once and cleared by redirect.

## Repository layout

```text
ocproxy.sh          thin entry point
install.sh          PATH symlink + completions
completions/        ocproxy.bash, _ocproxy, ocproxy.fish
lib/
  globals.sh        paths and state files
  runtime.sh        process, port, lock helpers
  json.sh           config read/write + migration
core/
  style.sh          colors, icons, mask, tables
  tokens.sh         client tokens
  upstreams.sh      upstream registry
  policy.sh         limits and allowlists
  tunnel.sh         cloudflared tunnel mode
  deps.sh           dependency check/install
  process.sh        start / stop / status
  logs.sh           structured log reader
  models.sh         live model discovery
  ui.sh             UI background lifecycle
proxy.mjs           HTTP data plane
ui/
  server.mjs        secure HTTP server + static from dist/
  auth.mjs          token/cookie handling
  api.mjs           JSON API handlers
  package.json      React + Vite deps (installed on first UI run)
  vite.config.js
  index.html
  src/              React app (App.jsx, panels.jsx, styles.css, api.js)
  dist/             built output (gitignored)
models.md           curated Go model guide
maintainer/         phases, systems, agents, shipped receipts
config.json logs/ run/ cache/   gitignored local state
```

## Maintainer docs

Contributor-only docs live in [`maintainer/`](./maintainer/). Start at
[`maintainer/phases/focus.md`](./maintainer/phases/focus.md) for the current phase and
[`maintainer/systems/`](./maintainer/systems/) for durable engineering maps.

## License

[MIT](./LICENSE) © 2026 zamdevio
