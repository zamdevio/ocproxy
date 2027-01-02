# Install the latest or selected ocproxy release binary on Windows.
# Downloads: GitHub release archive + SHA256SUMS for Windows x64.
# Version: -Version VER selects a release; defaults to this script's release tag or latest.
# Writes: ocproxy.exe and dashboard web files into the chosen dirs.
# PATH: adds the binary directory to the user PATH when needed.
param(
  [string]$BinDir = "",
  [string]$WebDir = "",
  [string]$Version = "",
  [switch]$Yes,
  [Alias("DryRun")]
  [switch]$WhatIf,
  [switch]$Help
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Repo = "zamdevio/ocproxy"
$Archive = "ocproxy-windows-x64.zip"
$Base = "https://github.com/$Repo/releases/latest/download"
$Api = "https://api.github.com/repos/$Repo/releases/latest"
$ReleaseTag = ""
$NpmHint = "pnpm add -g @zamdevio/ocproxy"
$Headers = @{ "User-Agent" = "ocproxy-install"; "Accept" = "application/vnd.github+json" }

if ($Help) {
  Write-Output "Install the latest ocproxy release binary."
  Write-Output ""
  Write-Output "  -BinDir DIR    Directory for ocproxy.exe"
  Write-Output "  -WebDir DIR    Directory for the dashboard files"
  Write-Output "  -Version VER   Release version to install (default: this script's release tag, else latest)"
  Write-Output "  -WhatIf        Print what would be downloaded and written, then exit"
  Write-Output "  -Yes           Use the defaults and skip the prompts"
  Write-Output "  -Help          Show this help"
  Write-Output ""
  Write-Output "Environment: OCPROXY_BIN_DIR, OCPROXY_INSTALL_DIR, OCPROXY_WEB_DIR, OCPROXY_VERSION"
  return
}

function Stop-Install([string]$Message) {
  throw $Message
}

function Write-Step([int]$Number, [string]$Text) {
  if ($env:NO_COLOR) { Write-Host "[$Number/6] $Text"; return }
  Write-Host "[$Number/6] $Text" -ForegroundColor Cyan
}

function Write-Ok([string]$Text) {
  if ($env:NO_COLOR) { Write-Host $Text; return }
  Write-Host $Text -ForegroundColor Green
}

function Write-WarnLine([string]$Text) {
  if ($env:NO_COLOR) { Write-Host $Text; return }
  Write-Host $Text -ForegroundColor Yellow
}

function Test-OnPath([string]$Dir) {
  $Normalized = $Dir.TrimEnd("\", "/")
  foreach ($Part in ($env:PATH -split ";")) {
    if ($Part -and ($Part.TrimEnd("\", "/") -ieq $Normalized)) { return $true }
  }
  return $false
}

function Add-UserPath([string]$Dir) {
  $Normalized = $Dir.TrimEnd("\", "/")
  $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
  if (-not $UserPath) { $UserPath = "" }
  foreach ($Part in ($UserPath -split ";")) {
    if ($Part -and ($Part.TrimEnd("\", "/") -ieq $Normalized)) { return $false }
  }
  $Next = if ($UserPath.Trim()) { "$Normalized;$UserPath" } else { $Normalized }
  [Environment]::SetEnvironmentVariable("Path", $Next, "User")
  return $true
}

function Get-DefaultWebDir {
  if ($env:OCPROXY_DATA_DIR) { return (Join-Path $env:OCPROXY_DATA_DIR "web") }
  if ($env:OCPROXY_HOME) { return (Join-Path $env:OCPROXY_HOME "data\web") }
  $Local = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $env:USERPROFILE "AppData\Local" }
  return (Join-Path $Local "ocproxy\web")
}

function Read-InstallDir([string]$Prompt, [string]$Fallback) {
  if ($Yes -or -not [Environment]::UserInteractive) { return $Fallback }
  try {
    $Answer = Read-Host "$Prompt [$Fallback]"
  }
  catch {
    return $Fallback
  }
  if ([string]::IsNullOrWhiteSpace($Answer)) { return $Fallback }
  return $Answer.Trim()
}

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}
catch {
  # Newer PowerShell already negotiates TLS.
}

if (-not $BinDir) {
  if ($env:OCPROXY_BIN_DIR) { $BinDir = $env:OCPROXY_BIN_DIR }
  elseif ($env:OCPROXY_INSTALL_DIR) { $BinDir = $env:OCPROXY_INSTALL_DIR }
}
if (-not $WebDir -and $env:OCPROXY_WEB_DIR) { $WebDir = $env:OCPROXY_WEB_DIR }
if (-not $Version -and $env:OCPROXY_VERSION) { $Version = $env:OCPROXY_VERSION }

$DefaultBin = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "ocproxy" } else { "" }
if (-not $DefaultBin -and -not $BinDir) {
  Stop-Install "LOCALAPPDATA is not set. Pass -BinDir, then run this installer again."
}
$DefaultWeb = Get-DefaultWebDir

if ($WhatIf) {
  if (-not $BinDir) { $BinDir = $DefaultBin }
  if (-not $WebDir) { $WebDir = $DefaultWeb }
  $DryTag = if ($Version) { if ($Version.StartsWith("v")) { $Version } else { "v$Version" } } elseif ($ReleaseTag) { $ReleaseTag } else { "latest" }
  if ($DryTag -eq "latest") {
    $DryBase = "https://github.com/$Repo/releases/latest/download"
    $DryVersion = "latest"
  }
  else {
    $DryBase = "https://github.com/$Repo/releases/download/$DryTag"
    $DryVersion = $DryTag
  }
  Write-Output "Dry run: nothing will be downloaded or written."
  Write-Output "Release: $DryVersion"
  Write-Output "Archive: $DryBase/$Archive"
  Write-Output "Checksums: $DryBase/SHA256SUMS"
  Write-Output "CLI: $(Join-Path $BinDir 'ocproxy.exe')"
  Write-Output "Dashboard: $WebDir"
  return
}

if ($env:NO_COLOR) { Write-Host "ocproxy release installer" }
else { Write-Host "ocproxy release installer" -ForegroundColor Cyan }

if (-not $BinDir) { $BinDir = Read-InstallDir "CLI directory" $DefaultBin }
if (-not $WebDir) { $WebDir = Read-InstallDir "Dashboard directory" $DefaultWeb }

$Dest = $BinDir
$Web = $WebDir

Write-Output "CLI directory: $Dest"
Write-Output "Dashboard directory: $Web"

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

if (Get-Command cloudflared -ErrorAction SilentlyContinue) {
  Write-Ok "cloudflared: found"
}
else {
  Write-WarnLine "cloudflared: not found (optional, used for tunnels)"
}
if (Get-Command tailscale -ErrorAction SilentlyContinue) {
  Write-Ok "tailscale: found"
}
else {
  Write-WarnLine "tailscale: not found (optional, used for tailnet access)"
}

if ((Test-Path $Dest) -and -not (Test-Path $Dest -PathType Container)) {
  Stop-Install "Install path $Dest exists and is not a directory. Choose a writable directory."
}
if ((Test-Path $Web) -and -not (Test-Path $Web -PathType Container)) {
  Stop-Install "Dashboard path $Web exists and is not a directory."
}

function Test-WritableParent([string]$Target) {
  $Probe = $Target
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
      Stop-Install "Cannot write to $Probe. Choose a writable directory."
    }
  }
}

Test-WritableParent $Dest
Test-WritableParent $Web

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
      Write-WarnLine "Download of $Label failed; retrying in ${Delay}s."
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

function Get-InstalledVersion([string]$Bin = "") {
  if (-not $Bin) { $Bin = Join-Path $Dest "ocproxy.exe" }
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

function Get-ExistingInstalls {
  $Found = New-Object System.Collections.Generic.List[string]
  $Candidates = New-Object System.Collections.Generic.List[string]
  $Candidates.Add((Join-Path $Dest "ocproxy.exe"))
  if ($env:LOCALAPPDATA) { $Candidates.Add((Join-Path $env:LOCALAPPDATA "ocproxy\ocproxy.exe")) }
  if ($env:LOCALAPPDATA) { $Candidates.Add((Join-Path $env:LOCALAPPDATA "pnpm\ocproxy.exe")) }
  if ($env:USERPROFILE) { $Candidates.Add((Join-Path $env:USERPROFILE ".bun\bin\ocproxy.exe")) }
  $Commands = @(Get-Command ocproxy -All -ErrorAction SilentlyContinue)
  foreach ($Command in $Commands) {
    if ($Command.Source) { $Candidates.Add($Command.Source) }
  }
  foreach ($Candidate in $Candidates) {
    if (-not $Candidate -or -not (Test-Path $Candidate)) { continue }
    $Resolved = (Resolve-Path $Candidate).Path
    if (-not $Found.Contains($Resolved)) { $Found.Add($Resolved) }
  }
  return $Found
}

function Show-ExistingInstalls([object[]]$Found) {
  if (-not $Found -or $Found.Count -eq 0) {
    Write-Output "No existing ocproxy install was found."
    return
  }
  Write-Output "Existing ocproxy installs:"
  foreach ($Bin in $Found) {
    $Version = Get-InstalledVersion $Bin
    if ($Version) { Write-Output "  $Bin ($Version)" }
    else { Write-Output "  $Bin" }
  }
  Write-Output "This installer can reinstall ocproxy into $Dest."
}

function Confirm-Reinstall([object[]]$Found) {
  if (-not $Found -or $Found.Count -eq 0) { return }
  if ($Yes -or -not [Environment]::UserInteractive) {
    Write-Output "Reinstalling into $Dest."
    return
  }
  $Answer = ""
  try { $Answer = Read-Host "Reinstall ocproxy into $Dest? [Y/n]" }
  catch { $Answer = "" }
  if ($Answer -match '^(n|no)$') {
    Write-Output "Install left unchanged."
    exit 0
  }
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
  $WantedTag = $ReleaseTag
  if ($Version) {
    $WantedTag = if ($Version.StartsWith("v")) { $Version } else { "v$Version" }
  }
  if ($WantedTag) {
    Write-Step 1 "Using release $WantedTag"
    $Latest = $WantedTag.TrimStart("v")
    $Base = "https://github.com/$Repo/releases/download/$WantedTag"
  }
  else {
    Write-Step 1 "Checking the latest release"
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
    $Base = "https://github.com/$Repo/releases/download/v$Latest"
  }

  Write-Step 2 "Looking for existing installs"
  $Found = @(Get-ExistingInstalls)
  Show-ExistingInstalls $Found
  Confirm-Reinstall $Found

  $Current = Get-InstalledVersion
  $CurrentLabel = if ($Current) { $Current } else { "none" }
  $PathCommand = Get-Command ocproxy -ErrorAction SilentlyContinue
  $PathVersion = $null
  if ($PathCommand -and $PathCommand.Source) { $PathVersion = Get-InstalledVersion $PathCommand.Source }
  Write-Output ""
  Write-Output "Current  $CurrentLabel"
  if ($PathVersion -and $PathVersion -ne $Current) {
    Write-Output "On PATH  $PathVersion ($($PathCommand.Source))"
  }
  Write-Output "Latest   $Latest"
  if ($Current -and $Current -eq $Latest) {
    Write-Output "Action   reinstall $Latest"
  }
  elseif ($Current -and (Compare-Version $Current $Latest) -gt 0) {
    Write-Output "Action   replace $Current with $Latest"
  }
  elseif ($Current) {
    Write-Output "Action   update $Current -> $Latest"
  }
  else {
    Write-Output "Action   install $Latest"
  }
  Write-Output ""

  Write-Step 3 "Downloading $Archive"
  Get-ReleaseFile "$Base/$Archive" (Join-Path $Tmp $Archive) $Archive "Release $Latest does not include $Archive yet (HTTP 404)."
  Write-Step 4 "Verifying SHA256SUMS"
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

  Write-Step 5 "Installing the binary and dashboard files"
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

  $WebParent = Split-Path $Web -Parent
  if ($WebParent) { New-Item -ItemType Directory -Path $WebParent -Force | Out-Null }
  $WebNew = "$Web.new"
  if (Test-Path $WebNew) { Remove-Item $WebNew -Recurse -Force }
  Copy-Item (Join-Path $Tmp "web") $WebNew -Recurse -Force
  if (Test-Path $Web) { Remove-Item $Web -Recurse -Force }
  Move-Item $WebNew $Web
  Set-Content -Path (Join-Path $Dest "ocproxy.webdir") -Value $Web -NoNewline

  $LegacyWeb = Join-Path $Dest "web"
  if ((Test-Path $LegacyWeb) -and ((Resolve-Path $LegacyWeb).Path -ne (Resolve-Path $Web).Path) -and (Test-Path (Join-Path $LegacyWeb "index.html"))) {
    Remove-Item $LegacyWeb -Recurse -Force
    Write-Output "Removed the previous dashboard files from $LegacyWeb."
  }

  Write-Step 6 "Checking the installed command"
  try {
    $Started = & $Target version 2>&1
  }
  catch {
    throw "The installed binary did not start. Install the npm package if this machine cannot run the release binary: $NpmHint"
  }
  if (-not $Started) {
    throw "The installed binary did not print a version."
  }

  Write-Ok "Installed $Started"
  Write-Output "  previous   $CurrentLabel"
  Write-Output "  installed  $Latest"
  Write-Output "  cli        $Target"
  Write-Output "  dashboard  $Web"

  $PathReady = $true
  if (-not (Test-OnPath $Dest)) {
    Write-WarnLine "$Dest is not on PATH."
    if (Add-UserPath $Dest) {
      Write-Output "Added $Dest to your user PATH."
    }
    else {
      Write-Output "$Dest is already in your user PATH."
    }
    $env:PATH = "$Dest;$env:PATH"
    Write-Output "This window can run ocproxy now."
    Write-Output "If ocproxy is still missing, run:"
    Write-Output "  `$env:PATH = `"$Dest;`$env:PATH`""
  }

  $Resolved = Get-Command ocproxy -ErrorAction SilentlyContinue
  if ($Resolved -and $Resolved.Source) {
    $ResolvedPath = (Resolve-Path $Resolved.Source -ErrorAction SilentlyContinue).Path
    $TargetPath = (Resolve-Path $Target -ErrorAction SilentlyContinue).Path
    if ($ResolvedPath -and $TargetPath -and ($ResolvedPath -ne $TargetPath)) {
      Write-WarnLine "This window currently runs $ResolvedPath."
      $env:PATH = "$Dest;$env:PATH"
      Write-Output "This window now prefers $Target."
      Write-Output "If the other install still runs first, run:"
      Write-Output "  `$env:PATH = `"$Dest;`$env:PATH`""
    }
  }

  $Resolved = Get-Command ocproxy -ErrorAction SilentlyContinue
  if ($Resolved -and $Resolved.Source) {
    $ResolvedPath = (Resolve-Path $Resolved.Source -ErrorAction SilentlyContinue).Path
    $TargetPath = (Resolve-Path $Target -ErrorAction SilentlyContinue).Path
    if ($ResolvedPath -and $TargetPath -and ($ResolvedPath -ne $TargetPath)) { $PathReady = $false }
  }
  elseif (-not (Test-OnPath $Dest)) {
    $PathReady = $false
  }

  if ($PathReady) {
    Write-Output "Next: ocproxy doctor check"
  }
  else {
    Write-Output "Run the installed binary directly:"
    Write-Output "  & `"$Target`" doctor check"
    Write-Output "A new terminal can use: ocproxy doctor check"
  }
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
