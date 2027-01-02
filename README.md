<div align="center">
  <img src="https://theocproxy.pages.dev/opencode.svg" width="72" height="72" alt="ocproxy mark" />

  <h1>ocproxy</h1>

  [![Platform: Linux · macOS · Windows](https://img.shields.io/badge/platform-Linux%20%C2%B7%20macOS%20%C2%B7%20Windows-1f5fd6?style=flat-square&labelColor=0a0c11)](#install)
  [![Providers: OpenAI · Anthropic · Gemini](https://img.shields.io/badge/providers-OpenAI%20%C2%B7%20Anthropic%20%C2%B7%20Gemini-1f5fd6?style=flat-square&labelColor=0a0c11)](#what-it-does)
  [![Storage: local-first](https://img.shields.io/badge/storage-local--first-1f5fd6?style=flat-square&labelColor=0a0c11)](#what-it-does)
  [![License: MIT](https://img.shields.io/badge/license-MIT-1f5fd6?style=flat-square&labelColor=0a0c11)](https://github.com/zamdevio/ocproxy/blob/main/LICENSE)

  <p><strong>Local proxy gateway for coding agents: one port, many providers, API tokens, policies, tunnels, and a dashboard.</strong></p>
  <p>
    Point Cursor, Claude Code, OpenCode, or any OpenAI, Anthropic, or Gemini SDK at
    one local endpoint. ocproxy keeps provider keys on your machine, gives each
    client its own API token and limits, can translate between wire formats, and
    exposes the same port over Tailscale or Cloudflare when you need it remotely.
  </p>
  <p>
    <a href="https://theocproxy.pages.dev/">Docs</a> ·
    <a href="https://github.com/zamdevio/ocproxy">GitHub</a> ·
    <a href="#quick-start">Quick start</a>
  </p>
  <p>
    <a href="https://theocproxy.pages.dev/#demo">
      <img src="https://img.shields.io/badge/%E2%96%B6_Watch_the_full_promo_with_sound-034cff?style=for-the-badge" alt="Watch the full promo with sound" />
    </a>
  </p>
  <a href="https://theocproxy.pages.dev/#demo">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://theocproxy.pages.dev/demo/ocproxy.dark.png" />
      <source media="(prefers-color-scheme: light)" srcset="https://theocproxy.pages.dev/demo/ocproxy.light.png" />
      <img src="https://theocproxy.pages.dev/demo/ocproxy.dark.png" alt="ocproxy demo video" width="920" />
    </picture>
  </a>
</div>

## What it does

- **One local port** — data plane (`/v1`, OpenAI, Anthropic, and Gemini routes),
  dashboard, and mesh share port `7410`.
- **Bring your own providers** — OpenCode Go, OpenCode Console, OpenCode free
  models, or any OpenAI-, Anthropic-, or Gemini-compatible endpoint.
- **Protocol translation** — OpenAI clients can talk to Anthropic or Gemini
  providers and the reverse, including streamed responses.
- **API tokens and policies** — hashed secrets, expiry, rotation, provider
  allowlists, model rules, rate limits, body caps, and usage.
- **Provider mesh** — register worker nodes as extra backends; the primary merges
  catalogs and fails over without a second gateway port.
- **Exposure when you need it** — loopback by default; Tailscale serve and
  Cloudflare quick or named tunnels on demand.
- **Dashboard** — request inspector, Playground, models, usage, tokens, policies,
  nodes, backups, logs, and a first-run setup wizard.
- **Local-first storage** — config and secrets stay on disk with owner-only
  permissions; the release binary does not need Bun at runtime.

## Install

### npm or pnpm (requires Bun 1.1+)

```bash
pnpm add -g @zamdevio/ocproxy
ocproxy doctor check
```

npm and source installs need Bun. The release binary does not.

### Release binary (Linux, macOS, Windows)

Download the installer, read it, then run it.

Linux and macOS:

```bash
curl -fsSLO https://github.com/zamdevio/ocproxy/releases/latest/download/install.sh
less install.sh
bash install.sh
```

Windows PowerShell:

```powershell
Invoke-WebRequest https://github.com/zamdevio/ocproxy/releases/latest/download/install.ps1 -OutFile install.ps1
notepad install.ps1
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

The installer checks the tools it needs, lists any existing ocproxy install,
verifies `SHA256SUMS`, asks where to install when a terminal is available, and
adds the binary directory to `PATH` when needed. Use `--bin-dir`, `--web-dir`,
and `--yes` on Linux/macOS, or `-BinDir`, `-WebDir`, and `-Yes` on Windows.
`--version VERSION` / `-Version VERSION` selects a release, and `--dry-run` /
`-WhatIf` prints what would be downloaded and written without changing anything.

### From source

```bash
git clone https://github.com/zamdevio/ocproxy.git
cd ocproxy
pnpm install
pnpm cli:build
cd apps/cli && pnpm add -g .
ocproxy doctor check
```

If the dashboard files go missing, `ocproxy pair assets --install` restores them.

## Quick start

```bash
ocproxy provider add go --type opencode-go --api-key oc_sk_...
ocproxy token add cursor --provider go
ocproxy service start
ocproxy pair start --remote local
```

`token add` prints the new token once; copy it. Point a client at
`http://127.0.0.1:7410/v1` and use that token as the API key. To check the
connection and list models the token can reach:

```bash
curl -sS http://127.0.0.1:7410/v1/models \
  -H "Authorization: Bearer $OCPROXY_TOKEN"
```

The response is a normal OpenAI-style list:

```json
{"object":"list","data":[{"id":"...","object":"model","owned_by":"go","provider":"opencode-go"}]}
```

`ocproxy pair start` opens pairing for the dashboard and prints a single-use
link. `ocproxy service enable` starts the service automatically at login.
`ocproxy completions auto` installs shell completions.

Need a different provider wire format? Run `ocproxy provider probe NAME` after
adding the provider so ocproxy knows which formats passed; see
[protocol translation](https://theocproxy.pages.dev/guides/protocol-translation).

## Connect a client

| Client | Setup |
|--------|-------|
| **Cursor / OpenAI SDK** | Base URL `http://127.0.0.1:7410/v1`, API key = your ocproxy token. |
| **Claude Code / Anthropic SDK** | Base URL `http://127.0.0.1:7410/anthropic`, API key = your ocproxy token. |
| **Gemini SDK** | Base URL `http://127.0.0.1:7410/gemini`, API key = your ocproxy token. |
| **OpenCode Go / Console** | Use the OpenAI-compatible endpoint; ocproxy derives a stable session header automatically. |

More in [connecting clients](https://theocproxy.pages.dev/guides/clients),
[providers](https://theocproxy.pages.dev/guides/providers), and
[session affinity](https://theocproxy.pages.dev/guides/session-affinity).

## Dashboard

`ocproxy pair start` prints a one-time pairing link that expires after five
minutes. `ocproxy pair rotate` mints a fresh link without restarting the
service. `ocproxy pair logout` revokes dashboard sessions.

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
- Backup and restore with dry-run plans and passwords

Browser callers get CORS headers on the data plane, `/health`, and
`/api/node-info` only; dashboard routes stay same-origin. Set `cors_origins`
when callers have known origins.

See the [dashboard guide](https://theocproxy.pages.dev/dashboard).

## Guides

- [Providers](https://theocproxy.pages.dev/guides/providers)
- [Protocol translation](https://theocproxy.pages.dev/guides/protocol-translation)
- [Connect a client](https://theocproxy.pages.dev/guides/clients)
- [Tokens and policies](https://theocproxy.pages.dev/guides/tokens)
- [Nodes and provider mesh](https://theocproxy.pages.dev/guides/nodes)
- [Playground and auto mesh](https://theocproxy.pages.dev/guides/playground)
- [Exposure with Tailscale and Cloudflare](https://theocproxy.pages.dev/guides/exposure)
- [Pairing](https://theocproxy.pages.dev/guides/pairing)
- [Backup and restore](https://theocproxy.pages.dev/guides/backup)
- [Service, reboot, and updates](https://theocproxy.pages.dev/guides/service)
- [CLI reference](https://theocproxy.pages.dev/cli)
- [Configuration](https://theocproxy.pages.dev/configuration)
- [Endpoints](https://theocproxy.pages.dev/endpoints)

## Update and uninstall

```bash
ocproxy upgrade
ocproxy upgrade --apply
```

`upgrade` checks for a newer release and marks the matching install path. For a
release binary, `--apply` verifies the archive checksum and swaps the binary;
for a package install, use the pinned pnpm, npm, or bun command it prints.

To uninstall a release binary, first stop the service and remove any login hook:

```bash
ocproxy service stop
ocproxy service disable
```

Then delete the installed binary and dashboard files. The installer prints both
paths (`cli` and `dashboard`); on Linux the defaults are `~/.local/bin/ocproxy`
and `~/.local/share/ocproxy/web`. Remove any `PATH` line the installer added to
your shell profile.

To uninstall a package install, remove the global package:

```bash
pnpm remove -g @zamdevio/ocproxy
```

Your data is not removed automatically. Delete the platform config, data, and
state directories when you no longer need it:

- Linux: `~/.config/ocproxy`, `~/.local/share/ocproxy`, `~/.local/state/ocproxy`, `~/.cache/ocproxy`
- macOS: `~/Library/Application Support/ocproxy` and `~/Library/Caches/ocproxy`
- Windows: `%APPDATA%\ocproxy` and `%LOCALAPPDATA%\ocproxy`

If you set `OCPROXY_HOME`, everything for that install is under that directory.

## Troubleshooting

- **Port already in use** — stop the other ocproxy with `ocproxy service stop`, or
  `ocproxy service start --yes` when the holder is another ocproxy. For a
  different process, the error prints the command to stop it.
- **Dashboard files missing** — run `ocproxy pair assets --install`.
- **Provider fails** — run `ocproxy provider test NAME` or inspect the error in
  the dashboard. Run `ocproxy doctor check` for environment checks.
- **Token rejected** — confirm it is an API token (`proxy` scope) for the
  provider, and check expiry on the API Tokens page or with `ocproxy token get`.
- **Remote surface returns 403** — the public surface access matrix may deny
  that capability. Change it in Settings → Public surface access or with
  `ocproxy config set ui.access.<surface>.<capability> true`.
- **Free lane fails** — OpenCode's free tier is unofficial and may change or be
  rate-limited. Prefer Go, Console, or your own API key for reliable use.

If nothing helps, open an issue with the output of `ocproxy doctor check --json`
and the relevant log from `ocproxy service logs`.

## Development

Requires Bun 1.1+ and pnpm.

```bash
pnpm install
pnpm dev
pnpm build
pnpm test
pnpm docs:dev
```

The repository is a pnpm workspace: `packages/core`, `packages/proxy`,
`apps/cli`, `apps/web`, and `apps/docs`. See
[CONTRIBUTING.md](https://github.com/zamdevio/ocproxy/blob/main/CONTRIBUTING.md)
and the [maintainer notes](https://github.com/zamdevio/ocproxy/tree/main/maintainer).

## Disclaimer

OpenCode's free tier is not a supported third-party API. The optional free lane
impersonates the official OpenCode CLI wire fingerprint to reach those models.
It may break on any OpenCode release, may be restricted or revoked by OpenCode
at any time, and using it may not comply with OpenCode's terms. It is provided
as-is, without affiliation with or endorsement by OpenCode. Prefer OpenCode Go,
Console, or a Console API key for supported access.

## License

MIT — see [LICENSE](https://github.com/zamdevio/ocproxy/blob/main/LICENSE).
