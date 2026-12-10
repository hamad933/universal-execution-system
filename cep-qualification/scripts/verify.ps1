$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).ProviderPath
$localDb=Join-Path $env:LOCALAPPDATA 'CEP_PRIVATE_RELEASE\cep.sqlite'
if(-not (Test-Path -LiteralPath $localDb)){throw 'Working SQLite missing; run setup.ps1'}
$ui=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:4173/' -TimeoutSec 15
if($ui.StatusCode -ne 200 -or $ui.Content -notmatch '<html'){throw 'UI HTTP failed'}
Write-Host 'PASS UI HTTP root'
$assets=@('startup.js','main.js','foundation/donor.css','vendor/xterm/xterm.mjs')
foreach($a in $assets){$r=Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:4173/'+$a) -TimeoutSec 15;if($r.StatusCode -ne 200){throw "Asset missing: $a"};Write-Host "PASS UI asset $a"}
$c=Invoke-RestMethod -Uri 'http://127.0.0.1:4174/v1/capabilities' -TimeoutSec 20
if($c.ok -ne $true){throw 'Capabilities failed'}
Write-Host 'PASS API capabilities'
$r=Invoke-RestMethod -Uri 'http://127.0.0.1:4174/v1/rq/descriptor' -TimeoutSec 20
if($r.ok -ne $true){throw 'RQ descriptor failed'}
Write-Host 'PASS RQ descriptor'
Write-Host 'SMOKE PASS; headed Chrome/ConPTY/save/reopen remain separate required tests.'
