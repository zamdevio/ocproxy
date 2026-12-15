# Install

Requires Bun 1.1 or newer. The same CLI runs on Linux, macOS, and Windows.

## From npm

```bash
pnpm add -g @zamdevio/ocproxy
ocproxy doctor
```

## From source

```bash
git clone https://github.com/zamdevio/ocproxy.git ~/Tools/ocproxy
cd ~/Tools/ocproxy
pnpm install
pnpm cli:build
cd apps/cli && pnpm add -g .
ocproxy doctor
```

## Release binary

Linux and macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.sh | bash
```

Windows PowerShell:

```powershell
irm https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.ps1 | iex
```

The installer downloads the matching GitHub release archive, checks
`SHA256SUMS`, and installs the binary plus the `web/` dashboard assets beside
it. Keep those two together. If that version is already installed, it stops
and says so. A missing release, a checksum failure, or a network error prints
the reason. Network failures are retried with backoff.

## First run

```bash
ocproxy upstream add go --type opencode-go --api-key oc_sk_...
ocproxy token add cursor my-cursor-secret --upstream go --protocol openai
ocproxy service start
ocproxy completions auto
ocproxy doctor
```

Point the client at `http://127.0.0.1:7410/v1` and use the client token as the
API key.
