$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).ProviderPath
$Targets = @(
    (Join-Path $Root 'tools\serve.mjs'),
    (Join-Path $Root 'stack\local-runtime\server.mjs')
)
$Processes = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'")
$Matched = @($Processes | Where-Object {
    $CommandLine = [string]$_.CommandLine
    $Found = $false
    foreach ($Target in $Targets) {
        if ($CommandLine.Contains($Target)) { $Found = $true; break }
    }
    $Found
})
if ($Matched.Count -eq 0) {
    Write-Host 'No Node processes for this CEP release were found.'
    return
}
foreach ($Process in $Matched) {
    Write-Host "Stopping CEP PID $($Process.ProcessId)"
    Stop-Process -Id $Process.ProcessId -ErrorAction Stop
}
