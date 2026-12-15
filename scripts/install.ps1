# Install the latest ocproxy release binary on Windows.
$ErrorActionPreference = "Stop"
$Repo = "zamdevio/ocproxy"
$Dest = if ($env:OCPROXY_INSTALL_DIR) { $env:OCPROXY_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "ocproxy" }
$Archive = "ocproxy-windows-x64.zip"
$Base = "https://github.com/$Repo/releases/latest/download"
$Api = "https://api.github.com/repos/$Repo/releases/latest"
$NpmHint = "pnpm add -g @zamdevio/ocproxy"
$Tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("ocproxy-install-" + [guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $Tmp | Out-Null

function Get-ReleaseFile([string]$Uri, [string]$OutFile, [string]$Label) {
  $Attempt = 1
  $Delay = 1
  while ($true) {
    try {
      $Response = Invoke-WebRequest -Uri $Uri -OutFile $OutFile -PassThru
      if ($Response.StatusCode -eq 200) { return }
    }
    catch {
      $Status = $null
      if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
        $Status = [int]$_.Exception.Response.StatusCode
      }
      if ($Status -eq 404) {
        throw "GitHub has no published release for $Label yet (HTTP 404). Install the npm package instead: $NpmHint"
      }
      if ($Attempt -ge 4) {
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

try {
  $LatestFile = Join-Path $Tmp "latest.json"
  Get-ReleaseFile $Api $LatestFile "the latest release"
  $LatestJson = Get-Content $LatestFile -Raw | ConvertFrom-Json
  $Latest = ([string]$LatestJson.tag_name).TrimStart("v")
  if (-not $Latest) {
    throw "The latest GitHub release did not include a version tag."
  }

  $Current = Get-InstalledVersion
  if ($Current -and $Current -eq $Latest) {
    Write-Output "ocproxy $Current is already installed at $(Join-Path $Dest 'ocproxy.exe')."
    return
  }
  if ($Current -and ([version]$Current -gt [version]$Latest)) {
    Write-Output "ocproxy $Current is installed at $(Join-Path $Dest 'ocproxy.exe'), which is newer than release $Latest."
    return
  }
  if ($Current) {
    Write-Output "Updating ocproxy $Current to $Latest."
  }
  else {
    Write-Output "Installing ocproxy $Latest."
  }

  Get-ReleaseFile "$Base/$Archive" (Join-Path $Tmp $Archive) $Archive
  Get-ReleaseFile "$Base/SHA256SUMS" (Join-Path $Tmp "SHA256SUMS") "SHA256SUMS"
  $Expected = (Get-Content (Join-Path $Tmp "SHA256SUMS") | Where-Object { $_ -match [regex]::Escape($Archive) } | ForEach-Object { ($_ -split "\s+")[0] } | Select-Object -First 1)
  $Actual = (Get-FileHash -Algorithm SHA256 (Join-Path $Tmp $Archive)).Hash.ToLowerInvariant()
  if (-not $Expected -or $Expected.ToLowerInvariant() -ne $Actual) {
    throw "Checksum mismatch for $Archive. The download was left uninstalled."
  }
  Expand-Archive -Path (Join-Path $Tmp $Archive) -DestinationPath $Tmp -Force
  if (-not (Test-Path (Join-Path $Tmp "ocproxy-windows-x64.exe")) -or -not (Test-Path (Join-Path $Tmp "web"))) {
    throw "The release archive is missing the binary or the dashboard assets."
  }
  New-Item -ItemType Directory -Path $Dest -Force | Out-Null
  Copy-Item (Join-Path $Tmp "ocproxy-windows-x64.exe") (Join-Path $Dest "ocproxy.exe") -Force
  $Web = Join-Path $Dest "web"
  if (Test-Path $Web) { Remove-Item $Web -Recurse -Force }
  Copy-Item (Join-Path $Tmp "web") $Web -Recurse -Force
  Write-Output "installed $(Join-Path $Dest 'ocproxy.exe') ($Latest)"
  Write-Output "dashboard assets: $Web"
  Write-Output "add $Dest to PATH if it is not already there"
}
catch {
  Write-Error $_.Exception.Message
  exit 1
}
finally {
  Remove-Item $Tmp -Recurse -Force -ErrorAction SilentlyContinue
}
