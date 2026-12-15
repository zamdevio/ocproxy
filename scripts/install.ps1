# Install the latest ocproxy release binary on Windows.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Repo = "zamdevio/ocproxy"
$Dest = if ($env:OCPROXY_INSTALL_DIR) { $env:OCPROXY_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "ocproxy" }
$Archive = "ocproxy-windows-x64.zip"
$Base = "https://github.com/$Repo/releases/latest/download"
$Api = "https://api.github.com/repos/$Repo/releases/latest"
$NpmHint = "pnpm add -g @zamdevio/ocproxy"
$Headers = @{ "User-Agent" = "ocproxy-install"; "Accept" = "application/vnd.github+json" }

function Stop-Install([string]$Message) {
  throw $Message
}

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}
catch {
  # Newer PowerShell already negotiates TLS.
}

if (-not $env:LOCALAPPDATA -and -not $env:OCPROXY_INSTALL_DIR) {
  Stop-Install "LOCALAPPDATA is not set. Set OCPROXY_INSTALL_DIR, then run this installer again."
}

$Arch = $env:PROCESSOR_ARCHITECTURE
if ($env:PROCESSOR_ARCHITEW6432) { $Arch = $env:PROCESSOR_ARCHITEW6432 }
if ($Arch -eq "x86") {
  Stop-Install "32-bit Windows is not supported. Install the npm package instead: $NpmHint"
}
if ($Arch -eq "ARM64") {
  Write-Output "This machine is ARM64. The release archive is the x64 build and needs x64 emulation."
}
elseif ($Arch -and $Arch -ne "AMD64") {
  Stop-Install "Unsupported architecture: $Arch. Install the npm package instead: $NpmHint"
}

foreach ($Name in @("Invoke-WebRequest", "Expand-Archive", "Get-FileHash")) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    Stop-Install "Missing required command: $Name. Update PowerShell, then run this installer again."
  }
}

Write-Output "Checking install tools."
Write-Output "Destination: $Dest"

if (Get-Command bun -ErrorAction SilentlyContinue) {
  Write-Output "bun: found. The release binary does not need it."
}
else {
  Write-Output "bun: not found. The release binary does not need it."
}
if (Get-Command cloudflared -ErrorAction SilentlyContinue) {
  Write-Output "cloudflared: found"
}
else {
  Write-Output "cloudflared: not found (optional, used for tunnels)"
}
if (Get-Command tailscale -ErrorAction SilentlyContinue) {
  Write-Output "tailscale: found"
}
else {
  Write-Output "tailscale: not found (optional, used for tailnet access)"
}

if ((Test-Path $Dest) -and -not (Test-Path $Dest -PathType Container)) {
  Stop-Install "Install path $Dest exists and is not a directory. Set OCPROXY_INSTALL_DIR to a writable directory."
}

$Probe = $Dest
while ($Probe -and -not (Test-Path $Probe)) {
  $Parent = Split-Path $Probe -Parent
  if (-not $Parent -or $Parent -eq $Probe) { break }
  $Probe = $Parent
}
if ($Probe -and (Test-Path $Probe)) {
  try {
    $ProbeFile = Join-Path $Probe (".ocproxy-write-" + [guid]::NewGuid().ToString())
    New-Item -ItemType File -Path $ProbeFile -Force | Out-Null
    Remove-Item $ProbeFile -Force
  }
  catch {
    Stop-Install "Cannot write to $Probe. Set OCPROXY_INSTALL_DIR to a writable directory."
  }
}

$Tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("ocproxy-install-" + [guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $Tmp | Out-Null

function Get-ReleaseFile([string]$Uri, [string]$OutFile, [string]$Label, [string]$Missing) {
  $Attempt = 1
  $Delay = 1
  while ($true) {
    try {
      $Response = Invoke-WebRequest -Uri $Uri -OutFile $OutFile -PassThru -Headers $Headers -UseBasicParsing
      if ($Response.StatusCode -eq 200) { return }
    }
    catch {
      $Status = $null
      if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
        $Status = [int]$_.Exception.Response.StatusCode
      }
      if ($Status -eq 404) {
        throw "$Missing Install the npm package instead: $NpmHint"
      }
      if ($Attempt -ge 4) {
        if ($Status -eq 403 -or $Status -eq 429) {
          throw "GitHub refused the download of $Label (HTTP $Status). Wait a minute, then run this installer again."
        }
        if ($Status) {
          throw "Could not download $Label (HTTP $Status). Check the network, then run this installer again."
        }
        throw "Could not reach GitHub while downloading $Label. Check the network, then run this installer again."
      }
      Write-Output "Download of $Label failed; retrying in ${Delay}s."
      Start-Sleep -Seconds $Delay
      $Attempt += 1
      $Delay *= 2
      continue
    }
    if ($Attempt -ge 4) {
      throw "Could not download $Label. Check the network, then run this installer again."
    }
    Write-Output "Download of $Label failed; retrying in ${Delay}s."
    Start-Sleep -Seconds $Delay
    $Attempt += 1
    $Delay *= 2
  }
}

function Get-InstalledVersion {
  $Bin = Join-Path $Dest "ocproxy.exe"
  if (-not (Test-Path $Bin)) { return $null }
  try {
    $Text = & $Bin version 2>$null
    if ($Text -match "ocproxy\s+(\S+)") { return $Matches[1] }
  }
  catch {
    return $null
  }
  return $null
}

function Compare-Version([string]$Left, [string]$Right) {
  try {
    return ([version]$Left).CompareTo([version]$Right)
  }
  catch {
    return [string]::Compare($Left, $Right, $true)
  }
}

try {
  $LatestFile = Join-Path $Tmp "latest.json"
  Get-ReleaseFile $Api $LatestFile "the latest release" "GitHub has no published release yet (HTTP 404)."
  $Raw = Get-Content $LatestFile -Raw
  if (-not $Raw -or $Raw -notmatch '"tag_name"') {
    throw "GitHub returned an unexpected release response. Run this installer again later."
  }
  $LatestJson = $Raw | ConvertFrom-Json
  $Latest = ([string]$LatestJson.tag_name).TrimStart("v")
  if (-not $Latest) {
    throw "The latest GitHub release did not include a version tag."
  }

  $Current = Get-InstalledVersion
  if ($Current -and $Current -eq $Latest) {
    Write-Output "ocproxy $Current is already installed at $(Join-Path $Dest 'ocproxy.exe')."
    return
  }
  if ($Current -and (Compare-Version $Current $Latest) -gt 0) {
    Write-Output "ocproxy $Current is installed at $(Join-Path $Dest 'ocproxy.exe'), which is newer than release $Latest."
    return
  }
  if ($Current) {
    Write-Output "Updating ocproxy $Current to $Latest."
  }
  else {
    Write-Output "Installing ocproxy $Latest."
  }

  Get-ReleaseFile "$Base/$Archive" (Join-Path $Tmp $Archive) $Archive "Release $Latest does not include $Archive yet (HTTP 404)."
  Get-ReleaseFile "$Base/SHA256SUMS" (Join-Path $Tmp "SHA256SUMS") "SHA256SUMS" "Release $Latest does not include SHA256SUMS yet (HTTP 404)."
  if (-not (Test-Path (Join-Path $Tmp $Archive)) -or ((Get-Item (Join-Path $Tmp $Archive)).Length -eq 0)) {
    throw "The downloaded archive $Archive is empty. The download was left uninstalled."
  }
  $Expected = (Get-Content (Join-Path $Tmp "SHA256SUMS") | Where-Object { $_ -match [regex]::Escape($Archive) } | ForEach-Object { ($_ -split "\s+")[0] } | Select-Object -First 1)
  if (-not $Expected) {
    throw "SHA256SUMS has no entry for $Archive. The download was left uninstalled."
  }
  $Actual = (Get-FileHash -Algorithm SHA256 (Join-Path $Tmp $Archive)).Hash.ToLowerInvariant()
  if ($Expected.ToLowerInvariant() -ne $Actual) {
    throw "Checksum mismatch for $Archive. The download was left uninstalled."
  }
  try {
    Expand-Archive -Path (Join-Path $Tmp $Archive) -DestinationPath $Tmp -Force
  }
  catch {
    throw "Could not extract $Archive."
  }
  if (-not (Test-Path (Join-Path $Tmp "ocproxy-windows-x64.exe")) -or -not (Test-Path (Join-Path $Tmp "web"))) {
    throw "The release archive is missing the binary or the dashboard assets."
  }
  if (-not (Test-Path (Join-Path $Tmp "web\index.html"))) {
    throw "The release archive is missing the dashboard page."
  }

  New-Item -ItemType Directory -Path $Dest -Force | Out-Null
  $Target = Join-Path $Dest "ocproxy.exe"
  $Staged = Join-Path $Dest "ocproxy.exe.new"
  Copy-Item (Join-Path $Tmp "ocproxy-windows-x64.exe") $Staged -Force
  try {
    Move-Item $Staged $Target -Force
  }
  catch {
    Remove-Item $Staged -Force -ErrorAction SilentlyContinue
    throw "Could not replace $Target. Stop the running service, then run this installer again."
  }
  $Web = Join-Path $Dest "web"
  $WebNew = Join-Path $Dest "web.new"
  if (Test-Path $WebNew) { Remove-Item $WebNew -Recurse -Force }
  Copy-Item (Join-Path $Tmp "web") $WebNew -Recurse -Force
  if (Test-Path $Web) { Remove-Item $Web -Recurse -Force }
  Move-Item $WebNew $Web

  try {
    $Started = & $Target version 2>&1
  }
  catch {
    throw "The installed binary did not start. Install the npm package if this machine cannot run the release binary: $NpmHint"
  }
  if (-not $Started) {
    throw "The installed binary did not print a version."
  }

  Write-Output "installed $Target ($Latest)"
  Write-Output "dashboard assets: $Web"
  Write-Output "version: $Started"
  $OnPath = ($env:PATH -split ";") | Where-Object { $_ -and ((Resolve-Path $_ -ErrorAction SilentlyContinue).Path -eq (Resolve-Path $Dest).Path) }
  if (-not $OnPath) {
    Write-Output "Add $Dest to PATH if it is not already there."
  }
  Write-Output "Next: ocproxy doctor check"
}
catch {
  $Message = $_.Exception.Message
  if (-not $Message) { $Message = "Install stopped unexpectedly. Run the installer again after checking the error." }
  Write-Error $Message
  exit 1
}
finally {
  if ($Tmp -and (Test-Path $Tmp)) {
    Remove-Item $Tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}
