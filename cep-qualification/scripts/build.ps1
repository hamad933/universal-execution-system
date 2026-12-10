$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).ProviderPath
Push-Location $Root
try {
    & py -3 (Join-Path $Root 'tools\extract_donor.py')
    if ($LASTEXITCODE -ne 0) { throw 'Donor HTML/CSS build failed' }
    & node (Join-Path $Root 'tools\build-runtime.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'TypeScript-to-runtime build failed' }
    & node (Join-Path $Root 'stack\native-typescript\foundation\operational\xterm-runtime-assets.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Terminal asset build failed' }
    Write-Host 'PASS complete reproducible runtime build'
}
finally { Pop-Location }
