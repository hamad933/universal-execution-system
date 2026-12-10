$ErrorActionPreference='Stop'
$Root=(Resolve-Path (Join-Path $PSScriptRoot '..')).ProviderPath
$ok=$true
$required='v22.16.0'
try { $version=(& node --version 2>$null).Trim(); if($LASTEXITCODE -ne 0 -or $version -ne $required){ Write-Host "FAIL Node expected $required; found $version"; $ok=$false } else { Write-Host "PASS Node $version" } } catch { Write-Host "FAIL Node missing"; $ok=$false }
try { $n=(& npm.cmd --version 2>$null).Trim(); if($LASTEXITCODE -ne 0){ throw 'npm failed' }; Write-Host "PASS npm $n" } catch { Write-Host 'FAIL npm missing'; $ok=$false }
$items=@('package.json','package-lock.json','stack\local-runtime\server.mjs','tools\serve.mjs','dist\index.html','dist\startup.js','dist\foundation\donor.css','database\cep.sqlite')
foreach($item in $items){$p=Join-Path $Root $item;if(Test-Path -LiteralPath $p -PathType Leaf){Write-Host "PASS $item"}else{Write-Host "FAIL missing $item";$ok=$false}}
if(-not $ok){throw 'Doctor checks failed'}
Write-Host 'PASS basic environment checks; Windows integration not yet established.'
