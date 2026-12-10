$ErrorActionPreference='Stop'
$Root=(Resolve-Path (Join-Path $PSScriptRoot '..')).ProviderPath
& (Join-Path $PSScriptRoot 'doctor.ps1')
if(-not $?) {throw 'Doctor failed'}
Push-Location $Root
try {
  if(-not (Test-Path -LiteralPath (Join-Path $Root 'node_modules\node-pty'))){
    Write-Host 'Installing dependencies once, using npm cache where possible...'
    & npm.cmd ci --prefer-offline --no-audit --no-fund
    if($LASTEXITCODE -ne 0){throw 'npm ci failed'}
  }else{Write-Host 'Dependencies already installed; skipping npm ci'}
  $DataRoot=Join-Path $env:LOCALAPPDATA 'CEP_PRIVATE_RELEASE'
  $Source=Join-Path $Root 'database\cep.sqlite'
  $Target=Join-Path $DataRoot 'cep.sqlite'
  if(-not (Test-Path -LiteralPath $Source -PathType Leaf)){throw 'Database template missing'}
  New-Item -ItemType Directory -Path $DataRoot -Force | Out-Null
  if(-not (Test-Path -LiteralPath $Target)){Copy-Item -LiteralPath $Source -Destination $Target -ErrorAction Stop; Write-Host "Installed personal DB: $Target"}
  else{Write-Host "Existing personal DB preserved: $Target"}
  Write-Host 'PASS Setup complete'
}finally{Pop-Location}
