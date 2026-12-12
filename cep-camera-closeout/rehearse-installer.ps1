$ErrorActionPreference='Stop'
$base=Join-Path $PSScriptRoot 'base'
$m=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'installer-manifest.json') -Raw|ConvertFrom-Json
$installers=@(Get-ChildItem -LiteralPath (Join-Path $env:RUNNER_TEMP 'cep-camera-installer') -Filter '*.ps1')
if($installers.Count -ne 1){throw 'INSTALLER_COUNT'}
$installer=$installers[0].FullName
$homeDir=Join-Path $env:RUNNER_TEMP ('cep-camera-rehearsal-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $homeDir|Out-Null
$utf8=[Text.UTF8Encoding]::new($false)
$lf=[string][char]10
function Assert($ok,[string]$msg){if(-not $ok){throw $msg}}
function Sha([string]$p){return (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
function Invoke-FixtureGit($r,[string[]]$a){& git -C $r @a|Out-Null;if($LASTEXITCODE -ne 0){throw ('GIT_FIXTURE '+($a -join ' '))}}
function Fixture([string]$name,[string]$basis='base'){
 $fixtureBase=Join-Path $PSScriptRoot $basis
 $w=Join-Path $homeDir $name;$r=Join-Path $w 'repo'
 New-Item -ItemType Directory -Path $r -Force|Out-Null
 foreach($f in $m.files){$dest=Join-Path $r $f.path;New-Item -ItemType Directory -Path ([IO.Path]::GetDirectoryName($dest)) -Force|Out-Null;[IO.File]::Copy((Join-Path $fixtureBase $f.path),$dest)}
 New-Item -ItemType Directory -Path (Join-Path $r 'authority') -Force|Out-Null
 [IO.File]::WriteAllText((Join-Path $r 'AGENTS.md'),'isolated rehearsal',$utf8)
 [IO.File]::WriteAllText((Join-Path $r '00_READ_FIRST.md'),'isolated rehearsal',$utf8)
 [IO.File]::WriteAllText((Join-Path $r 'authority/OWNER_CURRENT_RULES.json'),'{}',$utf8)
 [IO.File]::WriteAllText((Join-Path $r 'local-note.txt'),'original local note',$utf8)
 Invoke-FixtureGit $r @('init','-q');Invoke-FixtureGit $r @('config','core.autocrlf','false');Invoke-FixtureGit $r @('checkout','-q','-b','writer/codex-serial')
 Invoke-FixtureGit $r @('add','.');Invoke-FixtureGit $r @('-c','user.name=CEP Rehearsal','-c','user.email=cep-rehearsal@example.invalid','commit','-q','-m','isolated base')
 [IO.File]::WriteAllText((Join-Path $r 'local-note.txt'),'unrelated dirty local note',$utf8)
 $dbDir=Join-Path $w 'data/operational';New-Item -ItemType Directory -Path $dbDir -Force|Out-Null
 foreach($n in @('cep.sqlite','cep.sqlite-wal','cep.sqlite-shm')){[IO.File]::WriteAllText((Join-Path $dbDir $n),('ISOLATED_SENTINEL_'+$n),$utf8)}
 return $r
}
function State([string]$r){
 $s=[ordered]@{}
 foreach($f in $m.files){$p=Join-Path $r $f.path;if(Test-Path -LiteralPath $p){$s[$f.path]=Sha $p}}
 $s['unrelated']=Sha (Join-Path $r 'local-note.txt')
 foreach($n in @('cep.sqlite','cep.sqlite-wal','cep.sqlite-shm')){$s[$n]=Sha (Join-Path (Split-Path $r -Parent) ('data/operational/'+$n))}
 $s['HEAD']=(& git -C $r rev-parse HEAD).Trim();$s['branch']=(& git -C $r symbolic-ref --short HEAD).Trim()
 return ($s|ConvertTo-Json -Compress)
}
function Invoke-Installer([string]$r,[bool]$apply){
 $arg=@('-NoProfile','-ExecutionPolicy','Bypass','-File',$installer,'-Root',$r)
 if($apply){$arg+='-Apply'}
 $lines=@(& powershell.exe @arg);$code=$LASTEXITCODE
 $obj=($lines|Select-Object -Last 1)|ConvertFrom-Json
 if($null -eq $obj){throw ('NO_INSTALLER_RECEIPT '+($lines -join ' '))}
 return [pscustomobject]@{code=$code;result=$obj}
}
function Check-Target($r){foreach($f in $m.files){Assert ((Sha (Join-Path $r $f.path)) -ceq $f.afterSha256) ('TARGET_HASH '+$f.path)}}
try{
 $r=Fixture 'exact';$before=State $r
 $plan=Invoke-Installer $r $false;Assert ($plan.code -eq 0 -and $plan.result.status -eq 'PLAN_PASS' -and $plan.result.plannedChanges -eq 20 -and $plan.result.writesAttempted -eq 0) ('PLAN '+($plan.result|ConvertTo-Json -Compress));Assert ((State $r) -ceq $before) 'PLAN_WROTE'
 $ap=Invoke-Installer $r $true;Assert ($ap.code -eq 0 -and $ap.result.status -eq 'APPLY_READBACK_PASS' -and $ap.result.writesCompleted -eq 20 -and $ap.result.dbWrites -eq 0) ('APPLY '+($ap.result|ConvertTo-Json -Compress));Check-Target $r
 $a=$before|ConvertFrom-Json;$b=(State $r)|ConvertFrom-Json
 foreach($key in @('unrelated','cep.sqlite','cep.sqlite-wal','cep.sqlite-shm','HEAD','branch')){Assert ($a.$key -ceq $b.$key) ('CUSTODY '+$key)}
 $again=State $r;$id=Invoke-Installer $r $true;Assert ($id.code -eq 0 -and $id.result.status -eq 'ALREADY_APPLIED_PASS' -and $id.result.writesAttempted -eq 0) 'IDEMPOTENCE';Assert ((State $r) -ceq $again) 'IDEMPOTENCE_CHANGED'
 Write-Host 'PASS_INSTALLER_EXACT_PLAN_APPLY_IDEMPOTENT_CUSTODY'
 $c=Fixture 'conflict';$first=Join-Path $c $m.files[0].path;[IO.File]::WriteAllText($first,'LOCAL CONFLICT IN EVERY LINE',$utf8);$cb=State $c
 $stop=Invoke-Installer $c $true;Assert ($stop.code -ne 0 -and $stop.result.status -eq 'PREFLIGHT_STOP' -and $stop.result.writesAttempted -eq 0) ('CONFLICT '+($stop.result|ConvertTo-Json -Compress));Assert ((State $c) -ceq $cb) 'CONFLICT_WROTE'
 Invoke-FixtureGit $c @('branch','-m','wrong-branch');$cb=State $c;$wrong=Invoke-Installer $c $true;Assert ($wrong.code -ne 0 -and $wrong.result.writesAttempted -eq 0) 'WRONG_BRANCH';Assert ((State $c) -ceq $cb) 'WRONG_BRANCH_WROTE'
 $bad=Invoke-Installer $homeDir $true;Assert ($bad.code -ne 0 -and $bad.result.writesAttempted -eq 0) 'WRONG_ROOT'
 Write-Host 'PASS_INSTALLER_CONFLICT_WRONG_BRANCH_WRONG_ROOT_ZERO_WRITES'
 $x=Fixture 'context'
 $pair=@('stack/native-typescript/foundation/global/viewport-intent.ts','dist/foundation/global/viewport-intent.js')
 foreach($p in $pair){[IO.File]::AppendAllText((Join-Path $x $p),($lf+$lf+'// OWNER_UNRELATED_LOCAL_COMMENT'+$lf),$utf8)}
 $xb=State $x;$xp=Invoke-Installer $x $false
 Assert ($xp.code -eq 0 -and $xp.result.status -eq 'PLAN_PASS') ('CONTEXT_PLAN '+($xp.result|ConvertTo-Json -Compress));Assert ((State $x) -ceq $xb) 'CONTEXT_PLAN_WROTE'
 $xa=Invoke-Installer $x $true;Assert ($xa.code -eq 0 -and $xa.result.status -eq 'APPLY_READBACK_PASS') ('CONTEXT_APPLY '+($xa.result|ConvertTo-Json -Compress))
 foreach($p in $pair){Assert (([IO.File]::ReadAllText((Join-Path $x $p))).Contains('OWNER_UNRELATED_LOCAL_COMMENT')) ('CONTEXT_LOST '+$p)}
 foreach($f in $m.files){if($pair -notcontains $f.path){Assert ((Sha (Join-Path $x $f.path)) -ceq $f.afterSha256) ('CONTEXT_OTHER_PATH '+$f.path)}}
 $xstate=State $x;$xr=Invoke-Installer $x $true;Assert ($xr.code -eq 0 -and $xr.result.writesAttempted -eq 0) ('CONTEXT_IDEMPOTENCE '+($xr.result|ConvertTo-Json -Compress));Assert ((State $x) -ceq $xstate) 'CONTEXT_IDEMPOTENCE_WROTE'
 Write-Host 'PASS_INSTALLER_CONTEXT_MERGE_SOURCE_RUNTIME_AND_IDEMPOTENCE'
 $p=Fixture 'prior-exact' 'prior';$pb=State $p;$pp=Invoke-Installer $p $false
 Assert ($pp.code -eq 0 -and $pp.result.status -eq 'PLAN_PASS' -and $pp.result.plannedChanges -eq 6 -and $pp.result.writesAttempted -eq 0) ('PRIOR_PLAN '+($pp.result|ConvertTo-Json -Compress));Assert ((State $p) -ceq $pb) 'PRIOR_PLAN_WROTE'
 $pa=Invoke-Installer $p $true;Assert ($pa.code -eq 0 -and $pa.result.writesCompleted -eq 6) ('PRIOR_APPLY '+($pa.result|ConvertTo-Json -Compress));Check-Target $p
 $pc=Fixture 'prior-context' 'prior'
 foreach($path in $pair){[IO.File]::AppendAllText((Join-Path $pc $path),($lf+$lf+'// OWNER_UNRELATED_LOCAL_COMMENT'+$lf),$utf8)}
 $pca=Invoke-Installer $pc $true;Assert ($pca.code -eq 0 -and $pca.result.status -eq 'APPLY_READBACK_PASS') ('PRIOR_CONTEXT '+($pca.result|ConvertTo-Json -Compress))
 foreach($path in $pair){Assert (([IO.File]::ReadAllText((Join-Path $pc $path))).Contains('OWNER_UNRELATED_LOCAL_COMMENT')) ('PRIOR_CONTEXT_LOST '+$path)}
 foreach($f in $m.files){if($pair -notcontains $f.path){Assert ((Sha (Join-Path $pc $f.path)) -ceq $f.afterSha256) ('PRIOR_CONTEXT_OTHER_PATH '+$f.path)}}
 $pcs=State $pc;$pcr=Invoke-Installer $pc $true;Assert ($pcr.code -eq 0 -and $pcr.result.writesAttempted -eq 0) ('PRIOR_CONTEXT_IDEMPOTENCE '+($pcr.result|ConvertTo-Json -Compress));Assert ((State $pc) -ceq $pcs) 'PRIOR_CONTEXT_WROTE'
 Write-Host 'PASS_INSTALLER_PRIOR_EXACT_AND_CONTEXT'
 $hash=Sha $installer
 Write-Host ('PASS_INSTALLER_REHEARSAL '+(@{file=[IO.Path]::GetFileName($installer);sha256=$hash;bytes=(Get-Item -LiteralPath $installer).Length;changedPaths=20;windowsPowerShell=$PSVersionTable.PSVersion.ToString();cases=@('plan','apply','idempotent','conflict','wrong-branch','wrong-root','context-merge','context-idempotent','prior-exact','prior-context','prior-context-idempotent','custody')}|ConvertTo-Json -Compress))
}finally{Remove-Item -LiteralPath $homeDir -Recurse -Force -ErrorAction SilentlyContinue}
