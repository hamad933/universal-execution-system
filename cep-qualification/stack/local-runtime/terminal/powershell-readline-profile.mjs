import {existsSync,readFileSync} from 'node:fs';
import {join,delimiter,dirname} from 'node:path';
/** Explicit local PowerShell integration. Arbitrary terminal programs are untouched. */
export const POWERSHELL_READLINE_INTEGRATION='CEP_PSREADLINE_V1';
export const POWERSHELL_READLINE_SCRIPT=String.raw`
Import-Module PSReadLine -ErrorAction Stop
if((Get-Command Set-PSReadLineOption).Parameters.ContainsKey('PredictionSource')){Set-PSReadLineOption -PredictionSource None}
function global:Send-CepCaretReceipt {
 $line=''; $cursor=0
 [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$line,[ref]$cursor)
 $json=@{line=$line;cursor=$cursor}|ConvertTo-Json -Compress
 $payload=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))
 [Console]::Write("$([char]27)]633;CEP;caret;$payload$([char]7)")
}
Set-PSReadLineKeyHandler -Chord Alt+g -ScriptBlock {
 param($key,$arg)
 if($null -ne $arg){
  $line=''; $cursor=0
  [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$line,[ref]$cursor)
  if($arg -ge 0 -and $arg -le $line.Length){[Microsoft.PowerShell.PSConsoleReadLine]::SetCursorPosition([int]$arg)}
 }
 Send-CepCaretReceipt
}
Set-PSReadLineKeyHandler -Chord Alt+q -ScriptBlock { Send-CepCaretReceipt }
# Register cancellation in this session's actual keyboard layout as well.
# PSReadLine's inherited Latin-layout Ctrl+C binding can be absent in Arabic.
Set-PSReadLineKeyHandler -Chord Ctrl+c -Function CancelLine
Set-PSReadLineKeyHandler -Chord Ctrl+w -Function BackwardKillWord
Set-PSReadLineKeyHandler -Chord Ctrl+Delete -Function KillWord
Set-PSReadLineOption -PromptText '> '
function global:Clear-Host {
 # Clear the native viewport and emit the exact logical-presentation boundary.
 # The process, PSReadLine command history and provider audit remain untouched.
 [Console]::Write("$([char]27)[2J$([char]27)[3J$([char]27)[H$([char]27)]633;CEP;clear$([char]7)")
}
function global:prompt {
 $marker="$([char]27)]633;CEP;prompt$([char]7)"
 if($env:CEP_NODE_TERMINAL_DEVICE){ return $marker + 'ps:' + $env:CEP_NODE_TERMINAL_DEVICE + ' > ' }
 return $marker + 'PS [REAL:LOCAL-WINDOWS]> '
}
if($env:CEP_NODE_TERMINAL_DEVICE){function global:sim { [Console]::Write("$([char]27)]633;CEP;simulation$([char]7)") }}
`;

/** Reuse an installed compatible modern module without changing user profiles
 * or replacing Windows PowerShell's built-in installation. */
export function installedPowerShellReadLine(){
 const candidates=new Set();
 if(process.env.CEP_PSREADLINE_MODULE)candidates.add(process.env.CEP_PSREADLINE_MODULE);
 for(const dir of String(process.env.PATH||'').split(delimiter))if(dir&&existsSync(join(dir,'pwsh.exe')))candidates.add(join(dir,'Modules','PSReadLine','PSReadLine.psd1'));
 const modules=[];
 for(const path of candidates)try{const version=readFileSync(path,'utf8').match(/ModuleVersion\s*=\s*['"](\d+\.\d+\.\d+)/i)?.[1];const shell=join(dirname(dirname(dirname(path))),'pwsh.exe');if(version&&Number(version.split('.')[0])===2&&Number(version.split('.')[1])>=3)modules.push({path,version,shellExecutable:existsSync(shell)?shell:null});}catch{}
 return modules.sort((a,b)=>b.version.localeCompare(a.version,undefined,{numeric:true}))[0]||null;
}
export function powerShellReadLineScript(moduleInfo=installedPowerShellReadLine()){
 return moduleInfo?POWERSHELL_READLINE_SCRIPT.replace('Import-Module PSReadLine -ErrorAction Stop',"Import-Module '"+moduleInfo.path.replace(/'/g,"''")+"' -ErrorAction Stop"):POWERSHELL_READLINE_SCRIPT;
}
