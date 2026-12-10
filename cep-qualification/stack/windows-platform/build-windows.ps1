$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $root 'bin'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$src = Join-Path $root 'src\main.cpp'
$exe = Join-Path $out 'cep-win-sidecar.exe'
$obj = Join-Path $out 'cep-win-sidecar.obj'
$compiler=Get-Command cl.exe -ErrorAction SilentlyContinue
$compilerKind='MSVC'
if($compiler){& $compiler.Source /nologo /std:c++17 /O2 /EHsc /MT /DUNICODE /D_UNICODE /DNOMINMAX $src /Fo:$obj /Fe:$exe /link /machine:x64 user32.lib shell32.lib advapi32.lib ws2_32.lib}
else {
  $cachedCompiler=[IO.Path]::GetFullPath((Join-Path $root '..\..\..\cache\tools\w64devkit\w64devkit\bin\g++.exe'))
  if(!(Test-Path -LiteralPath $cachedCompiler)){throw 'COMPATIBLE_LOCAL_CXX_COMPILER_REQUIRED'}
  $compiler=[pscustomobject]@{Source=$cachedCompiler};$compilerKind='w64devkit GCC'
  & $cachedCompiler -std=c++17 -O2 -municode -static -D_WIN32_WINNT=0x0A00 $src -o $exe -lws2_32 -luser32 -lshell32 -ladvapi32
}
if ($LASTEXITCODE -ne 0) { throw "C++ build failed: $LASTEXITCODE" }
$hash = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLowerInvariant()
$pin=Join-Path $root 'proof\EXPECTED_BINARY_SHA256.txt'
# This is a local build identity pin, never independent Product acceptance.
$hash | Set-Content -Encoding ascii -LiteralPath $pin
$receipt=@{ok=$true;binary=$exe;sha256=$hash;sourceSha256=(Get-FileHash $src -Algorithm SHA256).Hash.ToLowerInvariant();sourceDependencies=@{'clipboard-source-normalization.h'=(Get-FileHash (Join-Path $root 'src\clipboard-source-normalization.h') -Algorithm SHA256).Hash.ToLowerInvariant()};compiler=$compilerKind;compilerPath=$compiler.Source;target='windows-x64';proofPin=$pin;nativeProofExecuted=$false;acceptanceClaim='NONE'}
$receipt | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 -LiteralPath (Join-Path $out 'BUILD_RECEIPT.json')
$receipt | ConvertTo-Json -Depth 4
