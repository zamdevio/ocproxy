# Install the latest ocproxy release binary on Windows.
$ErrorActionPreference = "Stop"
$Repo = "zamdevio/ocproxy"
$Dest = if ($env:OCPROXY_INSTALL_DIR) { $env:OCPROXY_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "ocproxy" }
$Archive = "ocproxy-windows-x64.zip"
$Base = "https://github.com/$Repo/releases/latest/download"
$Tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("ocproxy-install-" + [guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $Tmp | Out-Null

try {
  Invoke-WebRequest -Uri "$Base/$Archive" -OutFile (Join-Path $Tmp $Archive)
  Invoke-WebRequest -Uri "$Base/SHA256SUMS" -OutFile (Join-Path $Tmp "SHA256SUMS")
  $Expected = (Get-Content (Join-Path $Tmp "SHA256SUMS") | Where-Object { $_ -match [regex]::Escape($Archive) } | ForEach-Object { ($_ -split "\s+")[0] } | Select-Object -First 1)
  $Actual = (Get-FileHash -Algorithm SHA256 (Join-Path $Tmp $Archive)).Hash.ToLowerInvariant()
  if (-not $Expected -or $Expected.ToLowerInvariant() -ne $Actual) {
    throw "checksum mismatch for $Archive"
  }
  Expand-Archive -Path (Join-Path $Tmp $Archive) -DestinationPath $Tmp -Force
  New-Item -ItemType Directory -Path $Dest -Force | Out-Null
  Copy-Item (Join-Path $Tmp "ocproxy-windows-x64.exe") (Join-Path $Dest "ocproxy.exe") -Force
  $Web = Join-Path $Dest "web"
  if (Test-Path $Web) { Remove-Item $Web -Recurse -Force }
  Copy-Item (Join-Path $Tmp "web") $Web -Recurse -Force
  Write-Output "installed $(Join-Path $Dest 'ocproxy.exe')"
  Write-Output "dashboard assets: $Web"
  Write-Output "add $Dest to PATH if it is not already there"
}
finally {
  Remove-Item $Tmp -Recurse -Force -ErrorAction SilentlyContinue
}
