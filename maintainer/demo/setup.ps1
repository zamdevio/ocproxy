$ErrorActionPreference = 'Stop'
$rest = @($args)

function Show-Help {
  @'
ocproxy demo setup (Windows PowerShell)

Usage:
  powershell -ExecutionPolicy Bypass -File maintainer/demo/setup.ps1 [options]

Options:
  -y, --yes       Install missing dependencies without prompting
  --check         Check only (default); never modifies the machine
  --force         Re-run pnpm install and recreate the Python venv
  --skip-chrome   Do not require Chrome
  -h, --help      Show this help

This wrapper finds or installs Bun, then runs scripts/setup.ts, which checks
bun, pnpm, repo deps, cuthol, the tts-command extension, uv/Python, ffmpeg and
Chrome. With -y/--yes it auto-installs what it safely can and creates the Python
venv at maintainer/demo/.work/.venv using uv.

Examples:
  powershell -ExecutionPolicy Bypass -File maintainer/demo/setup.ps1
  powershell -ExecutionPolicy Bypass -File maintainer/demo/setup.ps1 -y
  bun maintainer/demo/scripts/rebuild.ts -y
'@ | Write-Host
}

if ($rest -contains '-h' -or $rest -contains '--help' -or $rest -contains '-Help') {
  Show-Help
  exit 0
}
$yes = ($rest -contains '-y') -or ($rest -contains '--yes') -or ($rest -contains '-Yes')

function Find-Bun {
  $cmd = Get-Command bun -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $candidate = Join-Path $env:USERPROFILE '.bun\bin\bun.exe'
  if (Test-Path $candidate) { return $candidate }
  return $null
}

$bun = Find-Bun
if (-not $bun -and $yes) {
  Write-Host 'bun not found; installing Bun...'
  Invoke-RestMethod https://bun.sh/install.ps1 | Invoke-Expression
  $env:Path = (Join-Path $env:USERPROFILE '.bun\bin') + ';' + $env:Path
  $bun = Find-Bun
}
if (-not $bun) {
  Write-Error 'bun not found. Install it with: powershell -c "irm bun.sh/install.ps1 | iex", then re-run setup.ps1 -y'
  exit 1
}

$script = Join-Path $PSScriptRoot 'scripts\setup.ts'
if (-not (Test-Path $script)) {
  Write-Error "setup script missing: $script"
  exit 1
}

& $bun $script @rest
exit $LASTEXITCODE
