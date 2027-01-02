# Install

ocproxy runs on Linux, macOS, and Windows. Release binaries do not need Bun.
The npm package and source builds need **Bun 1.1 or newer**.

## From npm

```bash
pnpm add -g @zamdevio/ocproxy
ocproxy doctor check
```

## From source

```bash
git clone https://github.com/zamdevio/ocproxy.git
cd ocproxy
pnpm install
pnpm cli:build
cd apps/cli && pnpm add -g .
ocproxy doctor check
```

## Release binary

Download the installer first, read it, then run it.

Linux and macOS:

```bash
curl -fsSLO https://github.com/zamdevio/ocproxy/releases/latest/download/install.sh
less install.sh
bash install.sh
```

```bash
bash install.sh --yes
```

```bash
bash install.sh --bin-dir ~/.local/bin --web-dir ~/.local/share/ocproxy/web
bash install.sh --version 0.6.0
bash install.sh --dry-run
```

Windows PowerShell:

```powershell
Invoke-WebRequest https://github.com/zamdevio/ocproxy/releases/latest/download/install.ps1 -OutFile install.ps1
notepad install.ps1
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Yes
powershell -ExecutionPolicy Bypass -File .\install.ps1 -BinDir "$env:LOCALAPPDATA\ocproxy" -WebDir "$env:LOCALAPPDATA\ocproxy\web"
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Version 0.6.0
powershell -ExecutionPolicy Bypass -File .\install.ps1 -WhatIf
```

The installer checks for the tools it needs, reports whether cloudflared and
Tailscale are present, and lists any ocproxy install it finds on this machine.
An existing install can be replaced. It then downloads the matching GitHub
release archive and checks `SHA256SUMS`. `--version` / `-Version` selects a
release tag; without it the installer uses the latest release. `--dry-run` /
`-WhatIf` prints the download URLs and destination paths without writing
anything.

The binary goes in `~/.local/bin` on Linux and macOS, and in
`%LOCALAPPDATA%\ocproxy` on Windows. Dashboard files go in the platform data
directory: `~/.local/share/ocproxy/web` on Linux,
`~/Library/Application Support/ocproxy/web` on macOS, and
`%LOCALAPPDATA%\ocproxy\web` on Windows. When a terminal is available, the
installer asks for those two directories. `--bin-dir` and `--web-dir` set them,
and `--yes` keeps the defaults. On Windows the same choices are `-BinDir`,
`-WebDir`, and `-Yes`. Missing dashboard files can be restored with
`ocproxy pair assets --install`.

If ocproxy is already installed, the installer prints those paths and
versions. When a terminal is available and `--yes` is not set, it asks before
reinstalling. A piped install, or `--yes`, continues and replaces the files.
A missing release, a missing archive, a checksum failure, an unwritable
destination, or a network error prints the reason. Network failures are
retried with backoff. The installer prints the current version and the
requested release, and it shows each install step. If the install directory is
not on `PATH`, it adds that directory for later terminals and prints the
command that updates the current one. It also prints the full path of the
installed binary, so `doctor check` can run before `ocproxy` is on `PATH`.

The release archive contains the compiled binary and a `web/` directory. The
dashboard files are not stored inside the binary. The installer copies `web/`
into the dashboard directory. If those files are later missing and the binary
is still present, `ocproxy pair assets --install` copies a local dashboard
build when one exists, or downloads the matching release archive and restores
`web/`. If the binary itself is missing, run the installer again.

### Manual install from the release archive

Download the archive for your platform, `SHA256SUMS`, and the installer script
from the release page. Verify the checksum before extracting:

```bash
grep 'ocproxy-linux-x64.tar.gz' SHA256SUMS | sha256sum -c -
```

On macOS use `shasum -a 256 -c` with the matching line, or compare the printed
hash by hand. Then extract the archive, copy the binary to a directory on
`PATH`, and copy `web/` to the dashboard directory. On Windows, run
`Get-FileHash ocproxy-windows-x64.zip -Algorithm SHA256` and compare it with the
line in `SHA256SUMS`. When you download the script with `Invoke-WebRequest`,
use `-UseBasicParsing` on older PowerShell and run it with
`powershell -ExecutionPolicy Bypass -File .\install.ps1`; if Windows marks the
file as downloaded, `Unblock-File .\install.ps1` clears it.

## Quick start

```bash
ocproxy provider add go --type opencode-go --api-key oc_sk_...
ocproxy token add cursor --provider go
ocproxy service start
ocproxy doctor check
```

`token add` prints the API token once when no value is given. Point your app at
`http://127.0.0.1:7410/v1` and use the printed token as the API key.

Verify the token and reachable models:

```bash
curl -sS http://127.0.0.1:7410/v1/models \
  -H "Authorization: Bearer $OCPROXY_TOKEN"
```

The response is an OpenAI-style model list:

```json
{"object":"list","data":[{"id":"...","object":"model","owned_by":"go","provider":"opencode-go"}]}
```

Protocol translation is automatic when a provider has a passed format probe:
OpenAI, Anthropic, and Gemini clients can use providers that speak another
format. Run `ocproxy provider probe go` to record which formats work.

## Uninstall

Stop the service and remove the login hook:

```bash
ocproxy service stop
ocproxy service disable
```

Delete the binary and dashboard directories printed by the installer, then
remove any `PATH` line the installer added to your shell profile. For a package
install, run `pnpm remove -g @zamdevio/ocproxy`. Remove the platform config,
data, and state directories listed in the
[README](https://github.com/zamdevio/ocproxy#update-and-uninstall) if you no
longer need your tokens and settings.
