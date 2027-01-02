# Install

Requires Bun 1.1 or newer. The same CLI runs on Linux, macOS, and Windows.

## From npm

```bash
pnpm add -g @zamdevio/ocproxy
ocproxy doctor check
```

## From source

```bash
git clone https://github.com/zamdevio/ocproxy.git ~/Tools/ocproxy
cd ~/Tools/ocproxy
pnpm install
pnpm cli:build
cd apps/cli && pnpm add -g .
ocproxy doctor check
```

## Release binary

Download the installer first, read it, then run it.

Linux and macOS:

```bash
curl -fsSLO https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.sh
less install.sh
bash install.sh
```

```bash
bash install.sh --yes
```

```bash
bash install.sh --bin-dir ~/.local/bin --web-dir ~/.local/share/ocproxy/web
```

Windows PowerShell:

```powershell
Invoke-WebRequest https://raw.githubusercontent.com/zamdevio/ocproxy/main/scripts/install.ps1 -OutFile install.ps1
notepad install.ps1
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Yes
```

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -BinDir "$env:LOCALAPPDATA\ocproxy" -WebDir "$env:LOCALAPPDATA\ocproxy\web"
```

The installer checks for the tools it needs, reports whether cloudflared and
Tailscale are present, and lists any ocproxy install it finds on this machine.
An existing install can be replaced. It then downloads the matching GitHub
release archive and checks `SHA256SUMS`. The release binary does not need Bun.

The binary goes in `~/.local/bin` on Linux and macOS, and in
`%LOCALAPPDATA%\ocproxy` on Windows. Dashboard files go in the platform data
directory: `~/.local/share/ocproxy/web` on Linux, `~/Library/Application Support/ocproxy/web`
on macOS, and `%LOCALAPPDATA%\ocproxy\web` on Windows. When a terminal is
available, the installer asks for those two directories. `--bin-dir` and
`--web-dir` set them, and `--yes` keeps the defaults. On Windows the same
choices are `-BinDir`, `-WebDir`, and `-Yes`. Missing dashboard files can be
restored with `ocproxy pair assets --install`.

If ocproxy is already installed, the installer prints those paths and
versions. When a terminal is available and `--yes` is not set, it asks before
reinstalling. A piped install, or `--yes`, continues and replaces the files.
A missing release, a missing archive, a checksum failure, an unwritable
destination, or a network error prints the reason. Network failures are
retried with backoff. The installer prints the current version and the
latest release, and it shows each install step. If the install directory is
not on `PATH`, it adds that directory for later terminals and prints the
command that updates the current one. It also prints the full path of the
installed binary, so `doctor check` can run before `ocproxy` is on `PATH`.

The release archive contains the compiled binary and a `web/` directory. The
dashboard files are not stored inside the binary. The installer copies `web/`
into the dashboard directory. If those files are later missing and the binary
is still present, `ocproxy pair assets --install` copies a local dashboard
build when one exists, or downloads the matching release archive and restores
`web/`. If the binary itself is missing, run the installer again.

## Quick start

```bash
ocproxy provider add go --type opencode-go --api-key oc_sk_...
ocproxy provider probe go --format openai
ocproxy token add cursor --provider go
ocproxy service start
ocproxy completions auto
ocproxy doctor check
```

Point your app at `http://127.0.0.1:7410/v1` and use the printed API token as the
API key. With no secret, `ocproxy token add` mints one and shows it once.
Protocol translation is automatic: OpenAI, Anthropic, and Gemini clients can use
any provider that has a passed format probe.

Point your app at `http://127.0.0.1:7410/v1` and use the API token as the
API key.
