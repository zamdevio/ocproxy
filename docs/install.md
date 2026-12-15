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
curl -fsSL https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.sh | bash -s -- --yes
curl -fsSL https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.sh | bash -s -- --bin-dir ~/.local/bin --web-dir ~/.local/share/ocproxy/web
```

Windows PowerShell:

```powershell
irm https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.ps1 | iex
$install = irm https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.ps1
& ([scriptblock]::Create($install)) -Yes
& ([scriptblock]::Create($install)) -BinDir "$env:LOCALAPPDATA\ocproxy" -WebDir "$env:LOCALAPPDATA\ocproxy\web"
```

The installer checks for the tools it needs, reports whether cloudflared and
Tailscale are present, downloads the matching GitHub release archive, and
checks `SHA256SUMS`. The release binary does not need Bun.

The binary goes in `~/.local/bin` on Linux and macOS, and in
`%LOCALAPPDATA%\ocproxy` on Windows. Dashboard files go in the platform data
directory: `~/.local/share/ocproxy/web` on Linux, `~/Library/Application Support/ocproxy/web`
on macOS, and `%LOCALAPPDATA%\ocproxy\web` on Windows. When a terminal is
available, the installer asks for those two directories. `--bin-dir` and
`--web-dir` set them, and `--yes` keeps the defaults. On Windows the same
choices are `-BinDir`, `-WebDir`, and `-Yes`. Missing dashboard files can be
restored with `ocproxy pair assets --install`.

If that version is already installed and the dashboard files are present, it
stops and says so. A missing release, a missing archive, a checksum failure,
an unwritable destination, or a network error prints the reason. Network
failures are retried with backoff. If the install directory is not on `PATH`,
the installer says so.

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
