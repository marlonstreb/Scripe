# Builds Scripe-Setup.exe using a temporary copy of Node, so nothing has to be installed.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
Set-Location (Split-Path -Parent $PSScriptRoot)
$tools = Join-Path (Get-Location) '.build-node'
if (-not (Test-Path "$tools\node.exe")) {
  $base = 'https://nodejs.org/dist/latest-v24.x'
  $line = (Invoke-RestMethod "$base/SHASUMS256.txt") -split "`n" | Where-Object { $_ -match 'win-x64\.zip' } | Select-Object -First 1
  $hash, $name = $line.Trim() -split '\s+'
  Invoke-WebRequest "$base/$name" -OutFile node.zip -UseBasicParsing
  if ((Get-FileHash node.zip).Hash -ne $hash) { throw 'Download was damaged. Run this again.' }
  Expand-Archive node.zip -DestinationPath .build-tmp -Force
  Move-Item ".build-tmp\$($name -replace '\.zip$','')" $tools
  Remove-Item node.zip, .build-tmp -Recurse -Force
}
$env:Path = "$tools;$env:Path"
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
& "$tools\npm.cmd" install
if ($LASTEXITCODE) { throw 'Installing parts failed.' }
& "$tools\npm.cmd" run dist
if ($LASTEXITCODE) { throw 'Building failed.' }
explorer.exe (Join-Path (Get-Location) 'release')
