# CEP offline structural camera update. No network or database operations.
[CmdletBinding()]
param([string]$Root='D:\projects\Enterprise-Projects\CEP-Codex-Serial\repo',[switch]$Apply)
$ErrorActionPreference='Stop'
$utf8=[Text.UTF8Encoding]::new($false,$true)
$lf=[string][char]10
$crlf=([string][char]13)+$lf
$receipt=[ordered]@{id='__INSTALLER_ID__';root=$Root;branch=$null;head=$null;baselineMain='__BASE__';priorPublished='__PRIOR__';releaseMain='__MAIN__';releaseLight='__LIGHT__';apply=[bool]$Apply;status='STARTED';plannedChanges=0;writesAttempted=0;writesCompleted=0;dbWrites=0;files=@();error=$null;rollbackIssues=@()}
$payload=@'
__PAYLOAD_B64__
'@
$payloadSha='__PAYLOAD_SHA256__'
$plans=[Collections.Generic.List[object]]::new()
$written=[Collections.Generic.List[object]]::new()
$temp=$null;$zip=$null;$stream=$null;$exitCode=0
function Hash-Bytes([byte[]]$b){
 $h=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
}
function Normalize([byte[]]$b){return $utf8.GetString($b).Replace($crlf,$lf)}
function Run-Program([string]$exe,[string[]]$argv){
 $si=[Diagnostics.ProcessStartInfo]::new();$si.FileName=$exe
 $quoted=@(foreach($arg in $argv){if($arg.Contains('"') -or $arg.Contains($lf) -or $arg.Contains([string][char]13)){throw 'INVALID_PROCESS_ARGUMENT'};'"'+($arg -replace '(\\+)$','$1$1')+'"'})
 $si.Arguments=$quoted -join ' ';$si.UseShellExecute=$false;$si.CreateNoWindow=$true;$si.RedirectStandardOutput=$true;$si.RedirectStandardError=$true
 $p=[Diagnostics.Process]::new();$p.StartInfo=$si;$out=[IO.MemoryStream]::new()
 try{
  if(-not $p.Start()){throw 'PROCESS_START_FAILED'}
  $err=$p.StandardError.ReadToEndAsync();$p.StandardOutput.BaseStream.CopyTo($out);$p.WaitForExit()
  return [pscustomobject]@{Code=$p.ExitCode;Bytes=$out.ToArray();Error=$err.GetAwaiter().GetResult()}
 }finally{$out.Dispose();$p.Dispose()}
}
function Git-Text([string[]]$argv){
 $r=Run-Program $git (@('-C',$rootFull)+$argv)
 if($r.Code -ne 0){throw ('GIT_CHECK_FAILED: '+$r.Error)}
 return $utf8.GetString($r.Bytes).Trim()
}
function Read-Entry([string]$name){
 $e=$zip.GetEntry($name);if($null -eq $e){throw ('PAYLOAD_ENTRY_MISSING: '+$name)}
 if($e.Length -gt 10000000){throw ('PAYLOAD_ENTRY_TOO_LARGE: '+$name)}
 $ms=[IO.MemoryStream]::new();$s=$e.Open()
 try{$s.CopyTo($ms);return ,($ms.ToArray())}finally{$s.Dispose();$ms.Dispose()}
}
function Safe-Path([string]$rel){
 if($rel -notmatch '^(stack/native-typescript|dist)/foundation/((global|structured|structured/action-surfaces)/[A-Za-z0-9-]+\.(ts|js)|extensions\.css)$'){throw ('UNAUTHORIZED_PATH: '+$rel)}
 $path=[IO.Path]::GetFullPath([IO.Path]::Combine($rootFull,$rel.Replace('/','\')))
 if(-not $path.StartsWith($rootFull+'\',[StringComparison]::OrdinalIgnoreCase)){throw ('PATH_ESCAPE: '+$rel)}
 $item=Get-Item -LiteralPath $path -Force
 if($item.PSIsContainer){throw ('EXPECTED_FILE: '+$rel)}
 while($null -ne $item){
  if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw ('REPARSE_POINT: '+$item.FullName)}
  if([string]::Equals($item.FullName,$rootFull,[StringComparison]::OrdinalIgnoreCase)){return $path}
  if($item -is [IO.FileInfo]){$item=$item.Directory}else{$item=$item.Parent}
 }
 throw ('PATH_OUTSIDE_ROOT: '+$rel)
}
function Merge-Bytes([byte[]]$ours,[byte[]]$base,[byte[]]$theirs,[string]$rel){
 $o=Join-Path $temp 'ours';$b=Join-Path $temp 'base';$t=Join-Path $temp 'theirs';$oldText=Normalize $ours
 [IO.File]::WriteAllBytes($o,$utf8.GetBytes($oldText));[IO.File]::WriteAllBytes($b,$utf8.GetBytes((Normalize $base)));[IO.File]::WriteAllBytes($t,$utf8.GetBytes((Normalize $theirs)))
 $r=Run-Program $git @('merge-file','-p','--diff3','--',$o,$b,$t)
 if($r.Code -ne 0){throw ('AFFECTED_FILE_MERGE_CONFLICT: '+$rel+' '+$r.Error)}
 $newText=Normalize $r.Bytes
 if($newText -ceq $oldText){return ,$ours}
 $raw=$utf8.GetString($ours)
 if($raw.Contains($crlf) -and -not $raw.Replace($crlf,'').Contains($lf)){$newText=$newText.Replace($lf,$crlf)}
 return ,($utf8.GetBytes($newText))
}
function Replace-Atomic([string]$dest,[byte[]]$bytes){
 $swap=Join-Path ([IO.Path]::GetDirectoryName($dest)) ('.cep-camera-'+[Guid]::NewGuid().ToString('N')+'.tmp')
 try{
  $fs=[IO.File]::Open($swap,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$fs.Write($bytes,0,$bytes.Length);$fs.Flush($true)}finally{$fs.Dispose()}
  [IO.File]::Replace($swap,$dest,[NullString]::Value)
 }finally{if([IO.File]::Exists($swap)){[IO.File]::Delete($swap)}}
}
try{
 $rootFull=[IO.Path]::GetFullPath($Root).TrimEnd('\');$receipt.root=$rootFull
 $ri=Get-Item -LiteralPath $rootFull -Force
 if(-not $ri.PSIsContainer -or (($ri.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)){throw 'WRONG_ROOT'}
 $git=(Get-Command git -CommandType Application -ErrorAction Stop|Select-Object -First 1).Source
 $actualRoot=(Git-Text @('rev-parse','--show-toplevel')).Replace('/','\').TrimEnd('\')
 if(-not [string]::Equals($actualRoot,$rootFull,[StringComparison]::OrdinalIgnoreCase)){throw 'WRONG_REPOSITORY_ROOT'}
 $receipt.branch=Git-Text @('symbolic-ref','--short','HEAD');$receipt.head=Git-Text @('rev-parse','--verify','HEAD')
 if($receipt.branch -cne 'writer/codex-serial'){throw 'WRONG_BRANCH_EXPECTED_writer/codex-serial'}
 foreach($marker in @('AGENTS.md','00_READ_FIRST.md','authority/OWNER_CURRENT_RULES.json')){
  if(-not (Test-Path -LiteralPath (Join-Path $rootFull $marker) -PathType Leaf)){throw ('ORIGINAL_REPOSITORY_MARKER_MISSING: '+$marker)}
 }
 $temp=Join-Path ([IO.Path]::GetTempPath()) ('CEP_CAMERA_DELTA_'+[Guid]::NewGuid().ToString('N'));[IO.Directory]::CreateDirectory($temp)|Out-Null
 $compressed=[Convert]::FromBase64String($payload)
 if((Hash-Bytes $compressed) -cne $payloadSha){throw 'EMBEDDED_PAYLOAD_INTEGRITY_FAILURE'}
 Add-Type -AssemblyName System.IO.Compression;Add-Type -AssemblyName System.IO.Compression.FileSystem
 $stream=[IO.MemoryStream]::new($compressed);$zip=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Read,$true)
 $m=$utf8.GetString((Read-Entry 'manifest.json'))|ConvertFrom-Json
 if($m.base -cne $receipt.baselineMain -or $m.prior -cne $receipt.priorPublished -or $m.target -cne $receipt.releaseMain -or $m.light -cne $receipt.releaseLight){throw 'MANIFEST_IDENTITY_MISMATCH'}
 $owners=@('global/viewport-intent','structured/viewport-anchor','structured/clipboard-intent','structured/presentation-bridge','structured/surface-host','structured/unified-editor','structured/action-surfaces/canonical-block-menu','structured/table-presentation')
 $expected=@(foreach($owner in $owners){'stack/native-typescript/foundation/'+$owner+'.ts';'dist/foundation/'+$owner+'.js'})+@('stack/native-typescript/foundation/extensions.css','dist/foundation/extensions.css')
 if(@($m.files).Count -ne $expected.Count -or $zip.Entries.Count -ne (1+3*$expected.Count)){throw 'MANIFEST_SCOPE_MISMATCH'}
 foreach($rel in $expected){
  $entries=@($m.files|Where-Object {$_.path -ceq $rel});if($entries.Count -ne 1){throw ('MISSING_OR_DUPLICATE_PATH: '+$rel)}
  $e=$entries[0];$dest=Safe-Path $rel
  [byte[]]$base=Read-Entry ('before/'+$rel);[byte[]]$prior=Read-Entry ('prior/'+$rel);[byte[]]$target=Read-Entry ('after/'+$rel)
  if((Hash-Bytes $base) -cne $e.beforeSha256 -or (Hash-Bytes $target) -cne $e.afterSha256 -or $base.Length -ne $e.beforeBytes -or $target.Length -ne $e.afterBytes -or (Hash-Bytes $prior) -cne $e.priorSha256 -or $prior.Length -ne $e.priorBytes){throw ('FILE_PAYLOAD_MISMATCH: '+$rel)}
  [byte[]]$actual=[IO.File]::ReadAllBytes($dest);$oldHash=Hash-Bytes $actual;[byte[]]$desired=$target
  if($oldHash -ceq $e.afterSha256){$kind='ALREADY_EXACT';$desired=$actual}
  elseif($oldHash -ceq $e.beforeSha256){$kind='EXACT_BASE'}
  elseif((Normalize $actual) -ceq (Normalize $base)){$kind='EOL_COMPATIBLE_BASE'}
  elseif((Normalize $actual) -ceq (Normalize $target)){$kind='EOL_COMPATIBLE_TARGET'}
  elseif($oldHash -ceq $e.priorSha256){$kind='EXACT_PRIOR_PUBLISHED'}
  elseif((Normalize $actual) -ceq (Normalize $prior)){$kind='EOL_COMPATIBLE_PRIOR'}
  else{
   # Accept the intermediate published base only if its complete delta
   # already merges to the actual file without changing any byte of its text.
   $mergeBase=$base
   if($e.beforeSha256 -cne $e.priorSha256){
    try{[byte[]]$priorCheck=Merge-Bytes $actual $base $prior $rel;if((Normalize $priorCheck) -ceq (Normalize $actual)){$mergeBase=$prior}}catch{}
   }
   $desired=Merge-Bytes $actual $mergeBase $target $rel;$kind='CONTEXT_MERGE'
  }
  $plans.Add([pscustomobject]@{Path=$rel;Dest=$dest;Before=$actual;BeforeHash=$oldHash;Desired=$desired;DesiredHash=(Hash-Bytes $desired);TargetHash=$e.afterSha256;Kind=$kind})
 }
 # Contextual merges must preserve authored Source and its generated runtime.
 # Exact targets need neither Node nor an additional build.
 $generator=Join-Path $temp 'emit.cjs'
 $emitSource=@'
const fs=require('node:fs');const {stripTypeScriptTypes}=require('node:module');
const original=fs.readFileSync(process.argv[2],'utf8'),lines=original.split('\n');
const result=stripTypeScriptTypes(original,{mode:'strip'}).split('\n').map((line,i)=>!line.trim()&&lines[i]?.trim()?(line.endsWith('\r')?'\r':''):line).join('\n');
fs.writeFileSync(process.argv[3],result,'utf8');
'@
 [IO.File]::WriteAllText($generator,$emitSource,$utf8)
 foreach($owner in $owners){
  $sp=$plans|Where-Object {$_.Path -ceq ('stack/native-typescript/foundation/'+$owner+'.ts')}
  $dp=$plans|Where-Object {$_.Path -ceq ('dist/foundation/'+$owner+'.js')}
  if($sp.Kind -eq 'CONTEXT_MERGE' -or $dp.Kind -eq 'CONTEXT_MERGE'){
   $node=(Get-Command node -CommandType Application -ErrorAction Stop|Select-Object -First 1).Source
   $srcTemp=Join-Path $temp 'source.ts';$outTemp=Join-Path $temp 'emitted.js'
   [IO.File]::WriteAllBytes($srcTemp,$sp.Desired);if([IO.File]::Exists($outTemp)){[IO.File]::Delete($outTemp)}
   $r=Run-Program $node @($generator,$srcTemp,$outTemp)
   if($r.Code -ne 0 -or -not [IO.File]::Exists($outTemp)){throw ('CONTEXT_BUILD_FAILED: '+$owner+' '+$r.Error)}
   [byte[]]$emitted=[IO.File]::ReadAllBytes($outTemp)
   if((Normalize $emitted) -cne (Normalize $dp.Desired)){throw ('CONTEXT_SOURCE_RUNTIME_MISMATCH: '+$owner)}
   $dp.Desired=$emitted;$dp.DesiredHash=Hash-Bytes $emitted;$dp.Kind='CONTEXT_VERIFIED_RUNTIME'
  }
 }
 $cssSource=$plans|Where-Object {$_.Path -ceq 'stack/native-typescript/foundation/extensions.css'}
 $cssRuntime=$plans|Where-Object {$_.Path -ceq 'dist/foundation/extensions.css'}
 if((Normalize $cssSource.Desired) -cne (Normalize $cssRuntime.Desired)){throw 'CONTEXT_CSS_SOURCE_RUNTIME_MISMATCH'}
 $changes=@($plans|Where-Object {$_.BeforeHash -cne $_.DesiredHash});$receipt.plannedChanges=$changes.Count
 $receipt.files=@(foreach($p in $plans){[ordered]@{path=$p.Path;mode=$p.Kind;beforeSha256=$p.BeforeHash;resultSha256=$p.DesiredHash;exactPublishedTarget=($p.DesiredHash -ceq $p.TargetHash);write=($p.BeforeHash -cne $p.DesiredHash)}})
 foreach($p in $plans){if((Hash-Bytes ([IO.File]::ReadAllBytes((Safe-Path $p.Path)))) -cne $p.BeforeHash){throw ('CONCURRENT_FILE_CHANGE: '+$p.Path)}}
 if((Git-Text @('rev-parse','--verify','HEAD')) -cne $receipt.head -or (Git-Text @('symbolic-ref','--short','HEAD')) -cne $receipt.branch){throw 'REPOSITORY_CHANGED_DURING_PREFLIGHT'}
 if(-not $Apply){$receipt.status='PLAN_PASS'}
 else{
  foreach($p in $changes){
   if((Hash-Bytes ([IO.File]::ReadAllBytes((Safe-Path $p.Path)))) -cne $p.BeforeHash){throw ('CONCURRENT_FILE_CHANGE: '+$p.Path)}
   $receipt.writesAttempted++;Replace-Atomic $p.Dest $p.Desired;$written.Add($p);$receipt.writesCompleted++
   if((Hash-Bytes ([IO.File]::ReadAllBytes($p.Dest))) -cne $p.DesiredHash){throw ('WRITE_READBACK_MISMATCH: '+$p.Path)}
  }
  foreach($p in $plans){if((Hash-Bytes ([IO.File]::ReadAllBytes((Safe-Path $p.Path)))) -cne $p.DesiredHash){throw ('FINAL_READBACK_MISMATCH: '+$p.Path)}}
  if((Git-Text @('rev-parse','--verify','HEAD')) -cne $receipt.head -or (Git-Text @('symbolic-ref','--short','HEAD')) -cne $receipt.branch){throw 'REPOSITORY_CHANGED_DURING_APPLY'}
  $receipt.status=if($changes.Count -eq 0){'ALREADY_APPLIED_PASS'}else{'APPLY_READBACK_PASS'}
 }
}catch{
 $receipt.error=$_.Exception.Message;$exitCode=1
 if($written.Count -gt 0){
  for($i=$written.Count-1;$i -ge 0;$i--){$p=$written[$i]
   try{
    if((Hash-Bytes ([IO.File]::ReadAllBytes((Safe-Path $p.Path)))) -cne $p.DesiredHash){throw 'CONCURRENT_CHANGE_PRESERVED'}
    Replace-Atomic $p.Dest $p.Before
    if((Hash-Bytes ([IO.File]::ReadAllBytes($p.Dest))) -cne $p.BeforeHash){throw 'ROLLBACK_READBACK_FAILED'}
   }catch{$receipt.rollbackIssues+=($p.Path+': '+$_.Exception.Message)}
  }
  $receipt.status=if($receipt.rollbackIssues.Count){'APPLY_FAILED_ROLLBACK_INCOMPLETE'}else{'APPLY_FAILED_ROLLED_BACK'}
 }else{$receipt.status=if($receipt.writesAttempted -gt 0){'APPLY_FAILED_NO_WRITES'}else{'PREFLIGHT_STOP'}}
}finally{
 if($null -ne $zip){$zip.Dispose()};if($null -ne $stream){$stream.Dispose()}
 if($temp -and (Test-Path -LiteralPath $temp)){Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue}
}
$receipt|ConvertTo-Json -Depth 8 -Compress
exit $exitCode
