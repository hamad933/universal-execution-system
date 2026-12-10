$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).ProviderPath
$DataRoot = Join-Path $env:LOCALAPPDATA 'CEP_PRIVATE_RELEASE'
$Database = Join-Path $DataRoot 'cep.sqlite'
if (-not (Test-Path -LiteralPath $Database -PathType Leaf)) {
    throw 'Database not installed. Run .\scripts\setup.ps1 first.'
}

foreach ($Port in @(4173, 4174)) {
    $Client = New-Object System.Net.Sockets.TcpClient
    try {
        $Async = $Client.BeginConnect('127.0.0.1', $Port, $null, $null)
        if ($Async.AsyncWaitHandle.WaitOne(300)) {
            try {
                $Client.EndConnect($Async)
                throw "Port $Port is already occupied. No CEP process was started."
            }
            catch [System.Net.Sockets.SocketException] {
                # No active listener on this port.
            }
        }
    }
    finally {
        $Client.Dispose()
    }
}

function Start-CepConsole([string]$Name, [string]$Body) {
    $ScriptText = '$ErrorActionPreference = ''Stop''' + "`n" +
        'Set-Location -LiteralPath ' + "'" + $Root.Replace("'", "''") + "'" + "`n" + $Body
    $Encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($ScriptText))
    Start-Process -FilePath 'powershell.exe' -WorkingDirectory $Root -ArgumentList @(
        '-NoExit', '-EncodedCommand', $Encoded
    ) | Out-Null
    Write-Host "Started $Name in a separate Windows PowerShell console."
}

$ServerScript = Join-Path $Root 'stack\local-runtime\server.mjs'
$UiScript = Join-Path $Root 'tools\serve.mjs'
$ApiBody = @"
`$env:CEP_SQLITE_PATH = '$($Database.Replace("'", "''"))'
`$env:CEP_LOCAL_RUNTIME_ROOT = '$($DataRoot.Replace("'", "''"))'
`$env:CEP_LOCAL_RUNTIME_HOST = '127.0.0.1'
`$env:CEP_LOCAL_RUNTIME_PORT = '4174'
& node '$($ServerScript.Replace("'", "''"))'
"@
$UiBody = "& node '$($UiScript.Replace("'", "''"))' --port 4173 --host 127.0.0.1"

Start-CepConsole 'CEP API' $ApiBody
Start-CepConsole 'CEP UI' $UiBody
Write-Host 'UI  http://127.0.0.1:4173'
Write-Host 'API http://127.0.0.1:4174'
Write-Host 'Server output stays visible in their console windows.'
